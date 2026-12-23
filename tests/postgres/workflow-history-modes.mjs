import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

// A deployed pre-R2 row can contain private bytes: restart copies only the
// existing bytes to an inaccessible quarantine, never to a shareable archive.
export async function historicalModes({ db, rpc, as, read, acquire, commit, authz }) {
  const key = 'req:1'
  await db.exec('reset role')
  await db.query(`insert into public.workflow_records(team_id,record_key,requirement_id,revision,body) values(1,$1,1,1,$2)`, [key, '{"legacy":true}'])
  const source = (await db.query('select private.split_source(1,1) s')).rows[0].s
  const workflow = Number((await db.query(`insert into public.team_workflows(team_id,name) values(1,'仅澄清自定义') returning id`)).rows[0].id)
  await db.exec('set role authenticated'); await as(1)
  const step = (slot, actorId) => ({ slot, id: slot, label: slot, ...(actorId ? { actorId } : {}) })
  const steps = [step('clarifier', 1), step('spec_reviewer'), step('freeze')]
  const snapshot = JSON.stringify(source)
  let run = { runId: crypto.randomUUID(), log: [], cursor: 0, snapshot, snapshotHash: createHash('sha256').update(snapshot).digest('hex'),
    plan: { teamId: 1, requirementId: 1, workflow, name: '澄清', steps, targets: [], cloud: true, explicitReturns: true, skipped: [], risk: { level: 1, reasons: [], multi: false, policy: {} } } }
  const body = (next, extra = {}) => JSON.stringify({ schemaVersion: 1, policy: {}, run: next, ...extra })
  const restart = await rpc('workflow_history_restart', [1,key,1,body(run)])
  assert.equal(restart.revision, 2)
  assert.deepEqual(await rpc('workflow_history_read', [1,key]), [])
  await assert.rejects(db.query('select * from private.workflow_quarantined_history'), /permission denied/)
  assert.ok(!(await read(1,key)).body.includes('legacy'))
  const e = (s, kind, operatorId, round = 1) => ({ step: s, kind, round, operatorId, text: '业务决定', by: '人', at: 't' })
  const appended = (next, move = false) => ({ ...run, cursor: run.cursor + Number(move), log: [...run.log,next] })
  const handover = appended(e(steps[0], 'transfer', 1))
  handover.plan = { ...run.plan, steps: [{ ...steps[0], actorId: 5 }, ...steps.slice(1)] }
  let rev = (await rpc('workflow_transition', [1,key,restart.revision,body(handover)])).revision; run = handover
  await as(2)
  const approved = appended(e(run.plan.steps[0], 'pass', 5),true)
  rev = (await rpc('workflow_transition',[1,key,rev,body(approved)])).revision; run = approved
  const j = { id: 'clarify', at: 't', status: 'queued', label: '只读' }
  const lease = await acquire(1,key,rev,body(run,{job:j}),j.id)
  const allowed = await authz(1,1,'spec_review',snapshot,null,null,null,null,lease.leaseId,lease.leaseToken)
  assert.equal(allowed.authorized,true,JSON.stringify(allowed)); assert.equal(allowed.mode,'readonly'); assert.equal(allowed.signoff,null)
  assert.equal((await authz(1,1,'spec_review','{}')).errorCode,'SNAPSHOT_MISMATCH')
  const proposed = appended(e(run.plan.steps[1], 'proposal', 5), true)
  rev = (await commit(1,key,lease.revision,body(proposed),lease.leaseId,lease.leaseToken,'complete')).revision; run = proposed
  assert.deepEqual(await rpc('workflow_current_receipts',[1,key]), [])
  const fakeFreeze = { ...appended(e(steps[2],'freeze',1),true),revision:1 }
  await assert.rejects(rpc('workflow_transition',[1,key,rev,body(fakeFreeze)]),/SIGNOFF_MISSING/)
}
