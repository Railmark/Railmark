// Invoked against the isolated PGlite workflow fixture, in a rolled-back transaction.
import assert from 'node:assert/strict'

export async function checkCapabilityReceipts(db, receipts, rejected) {
  const current = async () => (await receipts()).find(r => r.eventKind === 'freeze')?.capabilityChecks
  const previous = await receipts()
  const freeze = previous.find(r => r.eventKind === 'freeze')
  const check = previous.findLast(r => r.eventKind === 'verify_receipt')
  assert.deepEqual(await current(), [])
  for (const table of ['capability_assertions', 'capability_verdicts']) {
    await rejected(() => db.query('select * from private.' + table), /permission denied/)
    await rejected(() => db.query('insert into private.' + table + ' default values'), /permission denied/)
  }
  await db.exec('reset role')
  const rule = async name => (await db.query(`insert into private.capability_assertions
      (freeze_id,tag,assertion_id,assertion_revision,verifier_id,verifier_revision,environment)
      values ($1,'AC1V2',$2,2,'local-verifier',1,'test') returning id`, [freeze.id,name])).rows[0].id
  const first = await rule('match')
  const second = await rule('compare')
  const completion = () => db.query('select private.require_capability_completion($1,$2,$3)',
    [freeze.teamId,freeze.requirementId,freeze.deliverySession])
  const put = async (r, status, id = check.id, build = 'b') => db.query(`insert into private.capability_verdicts
     (receipt_id,rule_id,build_digest,check_ids,outcome,observed_at,expires_at)
     values(encode(sha256(gen_random_uuid()::text::bytea),'hex'),$1,$2,array[$3::bigint],$4,
     clock_timestamp(),clock_timestamp()+interval '5 minutes')`, [r,build.repeat(64),id,status])
  const gate = async () => db.query(`insert into public.workflow_trusted_receipts
     (team_id,record_key,requirement_id,run_id,confirm_event_id,signed_source_hash,transport_hash,
     epoch,event_kind,step_id,round,actor_id,user_id,handoff_revision)
     select team_id,record_key,requirement_id,run_id,confirm_event_id,signed_source_hash,transport_hash,
     epoch,'tester_pass',step_id,round,actor_id,user_id,handoff_revision from public.workflow_trusted_receipts where id=$1`, [check.id])

  await rejected(() => put(first, 'passed', freeze.id), /CAPABILITY_UNVERIFIED/)
  await put(first, 'passed')
  await rejected(gate, /CAPABILITY_UNVERIFIED/)
  await rejected(completion, /CAPABILITY_UNVERIFIED/)
  await db.exec('set role authenticated')
  assert.deepEqual(await current(), [{ tag: 'AC1V2',status:'inconclusive',checks:[check.id] }])
  await db.exec('reset role')
  await rejected(() => put(second, 'passed', check.id, 'a'), /CAPABILITY_UNVERIFIED/)
  await put(second, 'passed')
  await gate()
  await completion()
  await db.exec('set role authenticated')
  assert.deepEqual(await current(), [{ tag: 'AC1V2',status:'passed',checks:[check.id] }])
  await db.exec('reset role')
  await put(first, 'failed')
  await put(first, 'passed')
  await rejected(gate, /CAPABILITY_UNVERIFIED/)
  await rejected(completion, /CAPABILITY_UNVERIFIED/)
  await rejected(() => db.exec("update private.capability_verdicts set outcome='passed'"), /RECEIPT_IMMUTABLE/)
  await db.query("update public.workflow_records set lease_expires_at=now() where team_id=$1 and record_key=$2", [check.teamId,check.recordKey])
  await rejected(() => put(first, 'passed'), /CAPABILITY_UNVERIFIED/)
  await db.exec('set role authenticated')
  assert.deepEqual(await current(), [{ tag: 'AC1V2',status:'failed',checks:[check.id] }])
  console.log('Capability evidence: assertions, build, lease, immutable failure and RLS passed')
}
