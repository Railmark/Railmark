// PGlite regression for Phase 1-B-F2 cloud workflow security: lease credentials, DTO guards, trusted authz, receipts, RLS.
import assert from 'node:assert/strict'
import { exerciseAcceptance } from './workflow-acceptance.mjs'
import { historicalModes } from './workflow-history-modes.mjs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'

const require = createRequire(resolve(process.argv[2] || '.', 'package.json'))
const { PGlite } = require('@electric-sql/pglite')
const db = new PGlite()
const sql = (file) => readFileSync(file, 'utf8')

try {
  await db.exec(`
    create role authenticated;
    create role anon;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create publication supabase_realtime;
    grant usage on schema auth to authenticated;
    alter default privileges in schema public grant select,insert,update,delete on tables to authenticated;
    alter default privileges in schema public grant usage,select on sequences to authenticated;
  `)
  for (const file of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    if (file.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/' + file))
  }
  await db.exec(sql('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0])

  const uid = (n) => '00000000-0000-0000-0000-00000000000' + n
  const as = (n) => db.exec("set request.jwt.claim.sub='" + uid(n) + "'")
  const rpc = async (fn, args) => (await db.query(
    `select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) r`, args,
  )).rows[0].r
  const wsCmd = async (team, c, expected = null, key = crypto.randomUUID()) =>
    Number((await db.query('select workspace_command($1,$2,$3,$4) id', [team, expected, key, c])).rows[0].id)
  const readWs = async (team = 1) => (await db.query('select planning_workspace($1) w', [team])).rows[0].w
  const read = (team, key, probe = false) => rpc('workflow_record_read', [team, key, probe])
  const draft = (team, key, exp, body) => rpc('workflow_draft_save', [team, key, exp, body])
  const acquire = (team, key, exp, body, jobId, ttl = 90) => rpc('workflow_lease_acquire', [team, key, exp, body, jobId, ttl])
  const renew = (team, key, leaseId, token, ttl = 90) => rpc('workflow_lease_renew', [team, key, leaseId, token, ttl])
  const commit = (team, key, exp, body, leaseId, token, action, ttl = 90) =>
    rpc('workflow_lease_commit', [team, key, exp, body, leaseId, token, action, ttl])
  const authz = (team, rid, action, snap = null, rev = null, proj = null, grp = null, br = null, lid = null, tok = null) =>
    rpc('workflow_execution_authorize', [team, rid, action, snap, rev, proj, grp, br, lid, tok])
  const legacyCmd = (team, key, exp, body, owner = '') => rpc('workflow_record_command', [team, key, exp, body, owner])
  const J = (obj) => JSON.stringify(obj)

  // 12. Direct writes, lease SELECT, SECURITY DEFINER search_path, and anon execute privileges.
  await as(1)
  for (const stmt of [
    "select * from public.workflow_records where team_id=1",
    "insert into public.workflow_records(team_id,record_key,revision,body) values(1,'line:x',1,'{\"schemaVersion\":1}')",
    "update public.workflow_records set body='{}' where team_id=1",
    'delete from public.workflow_records where team_id=1',
    "select * from public.workflow_record_archives where team_id=1",
    "select * from public.workflow_trusted_receipts where team_id=1",
    "insert into public.workflow_trusted_receipts(team_id,record_key,event_kind,step_id,round,actor_id,user_id) values(1,'line:x','freeze','freeze',1,1,'" + uid(1) + "')",
  ]) {
    await assert.rejects(db.query(stmt), /permission denied|insufficient_privilege/)
  }
  await db.exec('reset role')
  const fns = (await db.query(`
    select proname, prosecdef, proconfig,
           has_function_privilege('anon', p.oid, 'execute') as anon_exec,
           has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and proname like 'workflow_%'
  `)).rows
  assert.ok(fns.length >= 8)
  for (const fn of fns) {
    assert.equal(fn.prosecdef, true, fn.proname + ' must be security definer')
    assert.ok(fn.proconfig?.some((c) => c.startsWith('search_path=pg_catalog, public')), fn.proname + ' missing safe search_path')
    assert.equal(fn.anon_exec, false, fn.proname + ' must revoke anon execute')
    assert.equal(fn.auth_exec, true, fn.proname + ' must grant authenticated execute')
  }
  // Seed a historical legacy row without schemaVersion to confirm read compatibility.
  await db.query("insert into public.workflow_records(team_id,record_key,revision,schema_version,body) values(1,'line:legacy',1,0,'{\"workflow\":\"light\"}')")
  await db.exec('set role authenticated')

  // Setup project + signed requirement with deliveries.
  await as(1)
  const projId = Number((await db.query("select 1")).rows.length) // placeholder replaced after reset insert
  await db.exec('reset role')
  const projRow = (await db.query("insert into public.projects(team_id,name,canonical_remote,sort_order) values(1,'RepoA','https://github.com/org/repo.git',1) returning id")).rows[0]
  const p1 = Number(projRow.id)
  const team2Id = Number((await db.query("insert into public.teams(name,issue_prefix,created_by) values('外部团队','EXT','" + uid(3) + "') returning id")).rows[0].id)
  await db.query("insert into public.team_members(team_id,user_id,role) values($1,$2,'owner')", [team2Id, uid(3)])
  await db.query("insert into public.team_actors(team_id,kind,user_id,display_name,enabled) values($1,'human',$2,'Ext',true)", [team2Id, uid(3)])
  const pExt = Number((await db.query("insert into public.projects(team_id,name,sort_order) values($1,'ExtRepo',1) returning id", [team2Id])).rows[0].id)
  await db.exec('set role authenticated')
  void projId

  await as(1)
  const vid = await wsCmd(1, { kind: 'version', version: { id: 0, name: 'V-F2', state: 'open', health: 'on_track', startDate: '', releaseDate: '', description: '' } })
  const rid = await wsCmd(1, {
    kind: 'issue',
    input: {
      id: 0, versionId: vid, parentId: 0, title: '安全编排', category: 'business', direction: '',
      state: 'todo', priority: 'high', assignee: '小林', assigneeActorId: 5, productActorId: 1, engineerId: 5,
      labels: [], squadId: 0, workflowId: 0, background: '', implementation: 'impl', scope: '国内', acceptance: 'AC1 闭环',
      sourceUrl: '', projects: [{ projectId: p1, group: 'backend', state: 'todo', branch: 'feat/f2', baseBranch: 'main', pushTarget: '' }],
    },
  })
  const reqKey = 'req:' + rid

  // 1. Legacy record readable; two accounts read/write draft & lightweight probe.
  assert.equal((await read(1, 'line:legacy')).body, '{"workflow":"light"}')
  const emptyRead = await read(1, reqKey)
  assert.equal(emptyRead.locked, false)
  assert.equal(emptyRead.revision, 0)
  assert.equal(emptyRead.body, '')
  assert.equal(emptyRead.leaseExpiresAt, null)
  assert.equal(emptyRead.leaseOwnerIsSelf, false)
  assert.ok(typeof emptyRead.serverNow === 'string' && emptyRead.serverNow.length > 0)
  const d1 = await draft(1, reqKey, 0, J({ schemaVersion: 1, policy: { workflow: 'signed' } }))
  assert.equal(d1.revision, 1)
  await as(2)
  assert.equal((await read(1, reqKey)).revision, 1)
  assert.equal((await read(1, reqKey, true)).body, '')
  const d2 = await draft(1, reqKey, 1, J({ schemaVersion: 1, policy: { workflow: 'full' } }))
  assert.equal(d2.revision, 2)

  // Legacy 5-arg RPC must block any owner-based lease bypass.
  await assert.rejects(legacyCmd(1, reqKey, 2, J({ schemaVersion: 1, policy: {} }), 'fake-owner'), /LEASE_CREDENTIALS_REQUIRED/)

  // 9. Reject invalid schemaVersion, forbidden local/secret fields, non-zero directoryId, raw directory, raw diff.
  for (const [bad, re] of [
    [J({ policy: {} }), /INVALID_SCHEMA_VERSION/],
    [J({ schemaVersion: 2, policy: {} }), /INVALID_SCHEMA_VERSION/],
    [J({ schemaVersion: 1, policy: {}, leaseToken: 'secret' }), /FORBIDDEN_SECRET_FIELD/],
    [J({ schemaVersion: 1, policy: {}, job: { label: 'x', status: 'queued', at: 't', id: 'j1' } }), /LEASE_REQUIRED/],
    [J({ schemaVersion: 1, policy: {}, run: { plan: { teamId: 1, requirementId: rid, steps: [{ id: 's', slot: 'coder', label: 'c' }], targets: [{ directoryId: 7, projectName: 'a', branch: 'b', group: 'g' }] }, snapshot: '{"acceptance":"","children":[]}', cursor: 0, log: [] } }), /FORBIDDEN_LOCAL_FIELD/],
    [J({ schemaVersion: 1, policy: {}, run: { plan: { teamId: 1, requirementId: rid, steps: [{ id: 's', slot: 'coder', label: 'c' }] }, snapshot: '{"acceptance":"","children":[]}', cursor: 0, log: [{ step: { id: 's', slot: 'tester', label: 't' }, round: 1, at: 't', kind: 'draft', by: 'b', text: 'ok', check: { artifact: 'a', digest: 'd', base: 'b', status: 'passed', report: 'r', diff: '+secret' } }] } }), /FORBIDDEN_LOCAL_FIELD/],
    [J({ schemaVersion: 1, policy: {}, run: { plan: { teamId: 1, requirementId: rid, steps: [{ id: 's', slot: 'coder', label: 'c' }] }, snapshot: '{"acceptance":"","children":[]}', cursor: 0, log: [{ step: { id: 's', slot: 'coder', label: 'c' }, round: 1, at: 't', kind: 'draft', by: 'b', text: 'ok', product: { target: { directoryId: 0, projectName: 'p', branch: 'b', group: 'g' }, result: { artifact: 'a', digest: 'd', directory: '/Users/alice/repo', branch: 'b', baseCommit: 'c', changes: [] } } }] } }), /FORBIDDEN_LOCAL_FIELD/],
  ]) {
    await assert.rejects(draft(1, reqKey, 2, bad), re)
  }
  // Discussing paths/commands is valid; storing an actual host path or bearer token is not.
  await assert.rejects(draft(1, reqKey, 2, J({ schemaVersion: 1, policy: {}, pending: {
    text: '参考 /Users/alice/docs', evidence: {}, resolutions: {},
  } })), /FORBIDDEN_LOCAL_FIELD/)
  await assert.rejects(draft(1, reqKey, 2, J({ schemaVersion: 1, policy: {}, pending: {
    text: '', evidence: { AC1: 'Authorization: Bearer example-token-value' }, resolutions: {},
  } })), /FORBIDDEN_SECRET_FIELD/)
  const prose = await draft(1, reqKey, 2, J({
    schemaVersion: 1, policy: { workflow: 'signed', customTemplateHint: 'v1-slim' },
    pending: { text: '参考 <local-path> 与 diff --git 样例', evidence: { AC1: 'ok' }, resolutions: {} },
  }))
  assert.equal(prose.revision, 3)

  // 2 & 3. Exclusive lease credentials: cross-account AND same-account different-window rejection with same jobId.
  await as(1)
  const acq1 = await acquire(1, reqKey, 3, J({ schemaVersion: 1, policy: { workflow: 'signed' }, job: { id: 'pub-job', status: 'queued', at: 't', label: 'run' } }), 'pub-job', 60)
  assert.equal(acq1.locked, true)
  assert.equal(acq1.revision, 4)
  assert.ok(acq1.leaseToken.length >= 64)
  // Token hash must NOT be stored as plaintext leaseToken in workflow_records or body.
  await db.exec('reset role')
  const stored = (await db.query('select lease_token_hash, lease_user_id, body from public.workflow_records where team_id=1 and record_key=$1', [reqKey])).rows[0]
  assert.equal(stored.lease_user_id, uid(1))
  assert.notEqual(stored.lease_token_hash, acq1.leaseToken)
  assert.equal(stored.lease_token_hash.length, 64)
  assert.ok(!stored.body.includes(acq1.leaseToken))
  await db.exec('set role authenticated')

  // Same user, different window (no secret token / wrong token / same public jobId).
  await as(1)
  await assert.rejects(acquire(1, reqKey, 4, J({ schemaVersion: 1, policy: {}, job: { id: 'pub-job', status: 'queued', at: 't', label: 'x' } }), 'pub-job'), /LEASE_ACTIVE/)
  await assert.rejects(renew(1, reqKey, acq1.leaseId, 'wrong-token-00000000000000000000000000000000'), /LEASE_CREDENTIAL_INVALID/)
  await assert.rejects(commit(1, reqKey, 4, '', acq1.leaseId, 'wrong-token-00000000000000000000000000000000', 'release'), /LEASE_CREDENTIAL_INVALID/)

  // Different account knowing BOTH public jobId AND leaseId/leaseToken must be rejected by auth.uid() binding.
  await as(2)
  await assert.rejects(renew(1, reqKey, acq1.leaseId, acq1.leaseToken), /LEASE_OWNER_MISMATCH/)
  await assert.rejects(commit(1, reqKey, 4, J({ schemaVersion: 1, policy: {} }), acq1.leaseId, acq1.leaseToken, 'complete'), /LEASE_OWNER_MISMATCH/)
  await assert.rejects(commit(1, reqKey, 4, '', acq1.leaseId, acq1.leaseToken, 'release'), /LEASE_OWNER_MISMATCH/)
  await assert.rejects(draft(1, reqKey, 4, J({ schemaVersion: 1, policy: {} })), /LEASE_ACTIVE/)

  // 4 & 5. Legal renew, forced expiry, takeover by member 2, and late commit/renew rejection for old holder.
  await as(1)
  assert.equal((await renew(1, reqKey, acq1.leaseId, acq1.leaseToken, 60)).locked, true)
  const run1 = await commit(1, reqKey, 4, J({ schemaVersion: 1, policy: { workflow: 'signed' }, job: { id: 'pub-job', status: 'running', at: 't', label: 'run' } }), acq1.leaseId, acq1.leaseToken, 'save')
  assert.equal(run1.revision, 5)
  await db.exec('reset role')
  await db.query("update public.workflow_records set lease_expires_at = now() - interval '1 second' where team_id=1 and record_key=$1", [reqKey])
  await db.exec('set role authenticated')
  await as(1)
  await assert.rejects(renew(1, reqKey, acq1.leaseId, acq1.leaseToken), /LEASE_EXPIRED/)
  await as(2)
  const acq2 = await acquire(1, reqKey, 5, J({ schemaVersion: 1, policy: { workflow: 'signed' }, job: { id: 'job-2', status: 'queued', at: 't', label: 'takeover' } }), 'job-2', 60)
  assert.equal(acq2.revision, 6)
  await as(1)
  await assert.rejects(commit(1, reqKey, 6, J({ schemaVersion: 1, policy: {} }), acq1.leaseId, acq1.leaseToken, 'complete'), /LEASE_OWNER_MISMATCH/)
  await as(2)
  assert.equal((await commit(1, reqKey, 6, J({ schemaVersion: 1, policy: { workflow: 'signed' } }), acq2.leaseId, acq2.leaseToken, 'complete')).locked, false)

  // 10. Authorization: pre-signoff allowed, post-signoff denied until signed, stale/snapshot/delivery mismatches caught.
  assert.equal((await authz(1, rid, 'clarify')).authorized, true)
  assert.equal((await authz(1, rid, 'clarify')).phase, 'pre_signoff')
  assert.equal((await authz(1, rid, 'edit', null, null, p1, 'backend', 'feat/f2')).errorCode, 'SIGNOFF_MISSING')

  await as(2)
  for (const [i, acceptance] of ['包括 "引号" 和 \\反斜杠\n边界条件', '多子需求，空范围'].entries())
    await wsCmd(1, { kind: 'issue', input: { id: 0, parentId: rid, versionId: vid, title: `子需求 ${i}`, acceptance, scope: '', implementation: '' } })
  let ws = await readWs(1)
  const q = { id: crypto.randomUUID(), revision: 0, question: '范围？', impact: '国内', suggestion: '国内', required: true }
  await wsCmd(1, { kind: 'handoff', requirementId: rid, action: 'submit', expectedRound: 0, summary: '确认', questions: [q] }, ws.planning.revision)
  assert.equal((await authz(1, rid, 'locate')).errorCode, 'SIGNOFF_PENDING')
  await as(1)
  ws = await readWs(1)
  await wsCmd(1, { kind: 'handoff', requirementId: rid, action: 'confirm', expectedRound: 1, questions: [{ ...q, revision: 1, answer: '国内' }] }, ws.planning.revision)
  await as(2)
  const snapObj = (await authz(1, rid, 'locate')).signoff
  assert.ok(snapObj?.handoffRevision === 1 && snapObj.snapshotHash.length === 64)
  assert.equal((await authz(1, rid, 'edit', '{"title":"tampered","implementation":"impl","scope":"国内","acceptance":"AC1 闭环","children":[]}', 1, p1, 'backend', 'feat/f2')).errorCode, 'SNAPSHOT_MISMATCH')
  assert.equal((await authz(1, rid, 'edit', null, 1, pExt, 'backend', 'feat/f2')).errorCode, 'DELIVERY_TARGET_MISMATCH')
  assert.equal((await authz(1, rid, 'edit', null, 1, p1, 'backend', 'feat/wrong')).errorCode, 'DELIVERY_TARGET_MISMATCH')
  assert.equal((await authz(1, rid, 'edit', null, 1, p1, 'backend', 'feat/f2')).errorCode, 'LEASE_REQUIRED')

  await exerciseAcceptance({ db, rpc, draft, acquire, commit, authz, read, as, rid, p1, reqKey })

  await historicalModes({ db, rpc, as, read, acquire, commit, authz })
  // 8. Cross-team isolation.
  await as(3)
  await assert.rejects(read(1, reqKey), /TEAM_ACCESS_REVOKED/)
  assert.equal((await authz(1, rid, 'clarify')).errorCode, 'TEAM_ACCESS_REVOKED')
  assert.equal((await authz(team2Id, rid, 'clarify')).errorCode, 'REQUIREMENT_NOT_FOUND')

  // 10b. Scope change invalidates signature.
  await as(1)
  ws = await readWs(1)
  const curReq = ws.requirements.find((r) => r.id === rid)
  await wsCmd(1, { kind: 'issue', input: { id: rid, revision: curReq.revision, versionId: vid, parentId: 0, title: '安全编排-已改签', category: 'business', direction: '', state: 'todo', priority: 'high', assignee: '小林', assigneeActorId: 5, productActorId: 1, engineerId: 5, labels: [], squadId: 0, workflowId: 0, background: '', implementation: 'impl', scope: '全球', acceptance: 'AC1 闭环', sourceUrl: '', projects: [{ projectId: p1, group: 'backend', state: 'todo', branch: 'feat/f2', baseBranch: 'main', pushTarget: '' }] } })
  assert.equal((await authz(1, rid, 'locate')).errorCode, 'SIGNOFF_STALE')
  await as(2)
  ws = await readWs(1)
  await wsCmd(1, { kind: 'handoff', requirementId: rid, action: 'submit', expectedRound: 1, summary: '范围已修订', questions: [{ ...q, id: crypto.randomUUID() }] }, ws.planning.revision)
  await as(1)
  ws = await readWs(1)
  const renewed = ws.planning.handoffs.findLast(h => h.requirementId === rid)
  await wsCmd(1, { kind: 'handoff', requirementId: rid, action: 'confirm', expectedRound: 2,
    questions: renewed.questions.map(x => ({ ...x, answer: '全球' })) }, ws.planning.revision)
  assert.equal((await authz(1, rid, 'locate', null, 1)).errorCode, 'SIGNOFF_REVISION_MISMATCH')
  await assert.rejects(rpc('workflow_current_receipts', [1, reqKey]), /SIGNOFF_REVISION_MISMATCH/)

  // 6 & 7. Revocation, requirement cancel, and version release block writes & authz.
  ws = await readWs(1)
  await wsCmd(1, { kind: 'depart', actorId: 5, replacementId: 1, date: '2027-01-05', transferAssignments: false }, ws.planning.revision)
  await as(2)
  assert.equal((await authz(1, rid, 'clarify')).errorCode, 'TEAM_ACCESS_REVOKED')
  await assert.rejects(read(1, reqKey), /TEAM_ACCESS_REVOKED/)

  await as(1)
  ws = await readWs(1)
  await wsCmd(1, { kind: 'state', input: { id: rid, state: 'canceled', revision: ws.requirements.find((r) => r.id === rid).revision } })
  assert.equal((await authz(1, rid, 'clarify')).errorCode, 'REQUIREMENT_CANCELED')
  await assert.rejects(draft(1, reqKey, 10, J({ schemaVersion: 1, policy: {} })), /REQUIREMENT_CANCELED/)

  const frozenId = await wsCmd(1, { kind: 'issue', input: { id: 0, versionId: vid, title: '已发布版本中的需求', state: 'todo' } })
  const open = (await readWs()).versions.find(v => v.id === vid)
  await wsCmd(1, { kind: 'version', version: { id: vid, revision: open.revision, name: 'V-F2', state: 'released',
    health: 'on_track', startDate: '', releaseDate: '', description: '' } })
  await assert.rejects(draft(1, 'req:'+frozenId, 0, J({ schemaVersion: 1, policy: {} })), /已发布|冻结/)
  assert.equal((await authz(1,frozenId,'clarify')).errorCode,'VERSION_RELEASED')
  // 13. Transaction rollback leaves zero partial state across records, leases, and receipts.
  const badAcq = acquire(1, 'line:rollback', 0, J({ schemaVersion: 1, policy: {}, leaseToken: 'leak' }), 'rb-1')
  await assert.rejects(badAcq, /FORBIDDEN_SECRET_FIELD/)
  assert.equal((await read(1, 'line:rollback')).revision, 0)

  // 14. workflow_receipt_record enforces lease for execution receipts and records valid receipts.
  const recKey = 'req:1'
  await as(1)
  await assert.rejects(rpc('workflow_receipt_record', [1, recKey, 'verify_receipt', 'tester', 1, { artifact: 'a', digest: 'd', base: 'b', status: 'passed' }]), /LEASE_CREDENTIAL_INVALID|LEASE_NOT_FOUND/)
  const recOk = await rpc('workflow_receipt_record', [1, recKey, 'approval', 'review', 1, {}])
  assert.equal(recOk.eventKind, 'approval')
  assert.equal(recOk.actorId, 1)

  console.log('Phase 1-B-F2 PGlite security checks passed')
} finally {
  await db.close()
}
