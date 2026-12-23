import assert from 'node:assert/strict'
import { exerciseQueue } from './workflow-queue.mjs'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'

export async function exerciseAcceptance({ db, rpc, draft, acquire, commit, authz, read, as, rid, p1, reqKey }) {
  const sign = (await db.query('select source, source::text original from public.handoff_events where team_id=1 and requirement_id=$1 order by id desc limit 1', [rid])).rows[0]
  const snapshot = JSON.stringify({ children: sign.source.children.toReversed(), acceptance: sign.source.acceptance, implementation: sign.source.implementation, title: sign.source.title, scope: sign.source.scope })
  const snapshotHash = createHash('sha256').update(snapshot).digest('hex')
  const target = { projectId: p1, directoryId: 0, projectName: 'RepoA', group: 'backend', branch: 'feat/f2' }
  const bots = (await db.query("select id,bot_role from public.team_actors where team_id=1 and kind='bot' order by id")).rows
  const step = (slot, actorId) => ({ id: slot, slot, label: slot, ...(actorId ? { actorId } : {}) })
  const steps = [step('freeze'), step('coder', Number(bots.find(b => b.bot_role === 'coder').id)), step('tester', Number(bots.find(b => b.bot_role === 'verifier').id)), step('review', 5)]
  const plan = { teamId: 1, requirementId: rid, workflow: 'signed', name: '交付', steps, risk: { level: 2, multi: false, reasons: [], policy: {} }, skipped: [], targets: [target], explicitReturns: true, cloud: true }
  let run = { runId: crypto.randomUUID(), cursor: 0, plan, snapshot, snapshotHash, log: [] }
  const envelope = (r, extra = {}) => JSON.stringify({ schemaVersion: 1, policy: { approvals: { tester: 0 } }, run: r, ...extra })
  const entry = (s, kind, fields = {}) => ({ step: steps[s], kind, by: '成员', operatorId: 5, at: 't', round: 1, text: '人工核验', ...fields })
  const add = (e, move = false) => ({ ...run, cursor: run.cursor + Number(move), log: [...run.log, e] })
  let rev = (await read(1, reqKey)).revision
  const transition = (body) => rpc('workflow_transition', [1, reqKey, rev, body])
  const persist = (next, extra = {}) => next.runId === run.runId && next.log.length > run.log.length
    ? transition(envelope(next, extra)) : draft(1, reqKey, rev, envelope(next, extra))
  const save = async next => { const res = await persist(next); rev = res.revision; run = next }
  const receipts = () => rpc('workflow_current_receipts', [1, reqKey])
  await save(run)
  await assert.rejects(save({ ...run, cursor: 1 }), /INVALID_TRANSITION/)
  const frozen = { ...add(entry(0, 'freeze', { operatorId: 1 }), true), revision: 1 }
  await assert.rejects(draft(1, reqKey, rev, envelope(frozen)), /TRANSITION_REQUIRED/)
  assert.deepEqual(await receipts(), [])
  await save(frozen)
  const job = { id: 'exec-1', status: 'queued', at: 't', label: 'execute' }
  const lease = await acquire(1, reqKey, rev, envelope(run, { job }), job.id, 60)
  rev = lease.revision
  const worker = action => authz(1, rid, action, snapshot, 1, p1, target.group, target.branch, lease.leaseId, lease.leaseToken)
  const allowed = await worker('edit')
  assert.equal(allowed.authorized, true, JSON.stringify(allowed)); assert.equal(allowed.delivery.canonicalRemote, 'https://github.com/org/repo.git')
  assert.ok(allowed.validForMs > 0 && allowed.validForMs <= 60_000)
  assert.notEqual(allowed.signoff.signedSourceHash, snapshotHash)
  const machine = async (next, done = false) => {
    const res = await commit(1, reqKey, rev, envelope(next, done ? {} : { job: { ...job, status: 'running' } }), lease.leaseId, lease.leaseToken, done ? 'complete' : 'save')
    rev = res.revision; run = next
  }
  await assert.rejects(commit(1, reqKey, null, '', lease.leaseId, lease.leaseToken, 'release'), /CAS_INVALID/)
  const result = { artifact: '20261223-7', digest: 'a'.repeat(64), baseCommit: 'b'.repeat(40), directory: '', summary: '修复', branch: target.branch, changes: [{ status: 'M', path: 'src/file.ts' }], moreChanges: false }
  const edit = entry(1, 'edit', { product: { target, result } })
  await assert.rejects(machine(add(entry(1, 'edit', { product: { target, result: { ...result, changes: [{ status: 'M', path: '../priv' }] } } }))), /INVALID_DTO/)
  await machine(add(edit)); await machine(add(entry(1, 'pass'), true))
  assert.equal((await worker('edit')).errorCode, 'STEP_MISMATCH')
  assert.equal((await worker('recheck')).authorized, true)
  const check = { artifact: result.artifact, digest: result.digest, base: result.baseCommit, diff: '', status: 'passed', report: '实测正常', structured: { status: 'passed', cases: [{ title: '覆盖 AC1', passed: true }], redacted: true } }
  await assert.rejects(machine(add(entry(2, 'pass', { evidence: { AC1: '通过' } }), true)), /VERIFY_MISSING|EVIDENCE_MISSING/)
  const invalidWithinTransaction = async (act, regex) => {
    await db.exec('savepoint attempt')
    try { await assert.rejects(act(), regex) }
    finally { await db.exec('rollback to attempt; release attempt') }
  }
  const prior = { run, rev }
  await db.exec('begin')
  try {
    await machine(add(entry(2, 'verify', { check: { ...check, status: 'failed', structured: { status: 'failed', redacted: true } } })))
    for (const status of ['manual','passed'])
      await invalidWithinTransaction(() => machine(add(entry(2,'verify',{ check: { ...check, status, structured: { status, redacted: true } } }))), /RECEIPT_DOWNGRADE/)
    await invalidWithinTransaction(() => machine(add(entry(2, 'verify', { check: { ...check, report: '\t\n' } }))), /INVALID_CHECK/)
  } finally { await db.exec('rollback'); run = prior.run; rev = prior.rev }

  await machine(add(entry(2, 'verify', { check })), true)
  await assert.rejects(save({ ...run, log: run.log.map(e => e.kind === 'verify' ? { ...e, check: { ...e.check, report: '不同' } } : e) }), /RECEIPT_TAMPER/)
  await assert.rejects(save(add(edit)), /RECEIPT_FORGERY_BLOCKED/)
  await assert.rejects(draft(1, reqKey, rev, envelope(run, { pending: { text: '', evidence: {}, resolutions: {}, approvedBy: 1 } })), /APPROVER_SPOOF/)
  await assert.rejects(save(add(entry(3, 'pass'), true)), /INVALID_TRANSITION/)
  await assert.rejects(save(add(entry(2, 'pass', { evidence: {} }), true)), /EVIDENCE_MISSING/)
  const evidence = Object.fromEntries([sign.source, ...sign.source.children].flatMap(x => x.acceptance.split('\n').filter(t => t.trim()).map((_, i) => [(x.id ? `${x.id}-` : '') + `AC${i+1}`, '人工实测通过'])))
  await exerciseQueue(db, reqKey, evidence, false)
  await save(add(entry(2, 'pass', { evidence }), true))
  const real = await receipts()
  assert.deepEqual(real.map(x => x.eventKind), ['freeze', 'delivery_product', 'verify_receipt', 'tester_pass'])
  const vite = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true, watch: null, ws: false }, optimizeDeps: { noDiscovery: true } })
  try {
    const { validateDeliveryAndAcceptance } = await vite.ssrLoadModule('/lib/orchestration/acceptance.ts')
    const accept = (receipts) => validateDeliveryAndAcceptance(run, { cloud: true, snapshot: sign.original }, {
      stage: 'review', requireTrustedReceipts: true, trustedReceipts: receipts,
    })
    const valid = accept(real); assert.equal(valid.ok, true, JSON.stringify(valid.issues))
    for (const key of ['epoch','runId','confirmEventId','signedSourceHash','branch']) {
      assert.equal(accept(real.map(r => r.eventKind === 'verify_receipt' ? { ...r, [key]: 'other' } : r)).ok, false, key)
    }
    assert.equal(accept(real.filter(r => r.eventKind !== 'tester_pass')).ok, false)
  } finally { await vite.close() }
  await save(add(entry(3, 'pass'), true))
  assert.equal((await receipts()).at(-1).eventKind, 'review_decision')
  // A fresh instance must earn its own approvals and can legally run without any bots.
  const previous = [run]; const cleanSteps = [steps[0], step('coder'), { ...step('tester'), rejectTo: 'coder' }, { ...step('review', 5), approverId: 1 }]
  run = { runId: crypto.randomUUID(), cursor: 0, plan: { ...plan, steps: cleanSteps }, snapshot, snapshotHash, log: [] }
  const manual = async next => { const res = await persist(next, { previous }); rev = res.revision; run = next }
  await manual(run); assert.deepEqual(await receipts(), [])
  await manual({ ...add(entry(0, 'freeze', {operatorId:1}),true),revision:1 })
  await assert.rejects(manual(add(entry(1,'pass',{step:cleanSteps[1],text:'做好了'}),true)),/DELIVERY_REFERENCE_MISSING/)
  const builtLease = await acquire(1, reqKey, rev, envelope(run, { previous, job }), job.id, 60)
  rev = builtLease.revision
  const builtin = await authz(1, rid, 'edit', snapshot, 1, p1, target.group, target.branch, builtLease.leaseId, builtLease.leaseToken)
  assert.equal(builtin.authorized, true, JSON.stringify(builtin))
  assert.equal(builtin.executorKind, 'builtin_bot')
  assert.equal(builtin.executorActorId, 0)
  assert.equal(builtin.actorId, 5)
  rev = (await commit(1, reqKey, rev, envelope(run, { previous }), builtLease.leaseId, builtLease.leaseToken, 'complete')).revision
  await manual(add(entry(1,'pass',{step:cleanSteps[1],text:'PR #423'}),true)); await as(1)
  await exerciseQueue(db, reqKey, evidence, true)
  await manual({ ...add(entry(2, 'reject', { step: cleanSteps[2], operatorId: 1 })), cursor: 1 })
  assert.deepEqual((await receipts()).map(r => r.eventKind), ['freeze'])
  await as(2)
  await assert.rejects(manual(add(entry(1,'pass',{step:cleanSteps[1],round:2,text:'PR #423'}),true)), /DELIVERY_REFERENCE_MISSING/)
  await manual(add(entry(1,'pass',{step:cleanSteps[1],round:2,text:'PR #424'}),true))
  await as(1)
  await manual(add(entry(2,'pass',{step:cleanSteps[2],round:2,operatorId:1,evidence}),true)); await as(2)
  await assert.rejects(manual(add(entry(3,'pass',{step:cleanSteps[3]}),true)), /APPROVER_MISMATCH/)
  await as(1)
  await manual(add(entry(3,'pass',{step:cleanSteps[3],operatorId:1,approvedBy:1}),true))
  assert.deepEqual((await receipts()).map(r=>r.eventKind), ['freeze','manual_delivery','tester_pass','approval','review_decision'])
  await as(2)
  await assert.rejects(rpc('workflow_history_import', [1, reqKey, envelope(run)]), /INVALID_ARCHIVE/)
  const imported = await rpc('workflow_history_import', [1, reqKey, envelope({ ...run, runId: undefined })])
  const list = await rpc('workflow_history_read', [1, reqKey])
  assert.equal(list[0].archiveId, imported.archiveId); assert.equal(list[0].trusted, false)
  const readonly = await rpc('workflow_history_read', [1, reqKey, null, imported.archiveId])
  assert.equal(JSON.parse(readonly.body).run.runId, undefined)
  assert.equal((await receipts()).length, 5)
  await assert.rejects(rpc('workflow_history_restart', [1, reqKey, rev, envelope({ ...run, log: [], cursor: 0, revision: undefined })]), /ARCHIVE_NOT_LEGACY/)
  await db.exec('reset role')
  for (const branch of ['changed-target', target.branch])
    await db.query('update public.deliveries set branch=$1 where team_id=1 and requirement_id=$2 and project_id=$3', [branch, rid, p1])
  await db.exec('set role authenticated')
  await assert.rejects(receipts(), /DELIVERY_TARGET_MISMATCH/)
  await db.exec('begin')
  try {
    await db.exec('reset role')
    await db.query('delete from public.deliveries where team_id=1 and requirement_id=$1', [rid])
    await db.exec('set role authenticated')
    const history = [...previous,run]
    run = { runId: crypto.randomUUID(), cursor: 0, log: [], snapshot, snapshotHash, plan: { ...plan, targets: [], steps: cleanSteps } }
    const noProjects = async next => { const r = await persist(next,{ previous: history }); run = next; rev = r.revision }
    await noProjects(run)
    await noProjects({ ...add(entry(0, 'freeze', { operatorId: 1 }),true),revision:1 })
    await invalidWithinTransaction(() => noProjects(add(entry(1,'pass',{ step:cleanSteps[1],text:'完成' }),true)), /DELIVERY_REFERENCE_MISSING/)
    await noProjects(add(entry(1,'pass',{ step:cleanSteps[1],text:'PR #92' }),true))
    assert.equal((await receipts()).at(-1).eventKind, 'manual_delivery')
  } finally { await db.exec('rollback') }
}
