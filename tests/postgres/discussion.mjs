// This script creates an in-memory instance and never accepts a database URL.
import assert from 'node:assert/strict'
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
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (file.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/' + file))
    console.log(file, 'OK')
  }
  await db.exec(sql('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0])
  const uid = (n) => '00000000-0000-0000-0000-00000000000' + n
  const as = (n) => db.exec("set request.jwt.claim.sub='" + uid(n) + "'")
  const rpc = async (n, rid, cmd = null, team = 1) =>
    (await db.query('select discussion($1,$2,$3,$4) as result', [team, uid(n), rid, cmd])).rows[0].result
  const msg = { id: crypto.randomUUID(), body: '退款最多三次？', authorId: 1, mentions: [] }
  await rpc(2, 1, msg)
  await rpc(2, 1, msg)
  const rows = await rpc(2, 1)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].authorId, 5)
  assert.equal(rows[0].body, msg.body)
  await assert.rejects(rpc(2, 1, { ...msg, body: 'another' }))
  await assert.rejects(rpc(1, 1, msg))
  await assert.rejects(rpc(2, 1, null, 2))
  await assert.rejects(db.exec('delete from requirement_comments'))
  await as(1)
  const reply = { id: crypto.randomUUID(), body: '同意 @小林 #5', replyTo: msg.id, mentions: [5, 5, 1] }
  await rpc(1, 1, reply)
  await rpc(1, 1, reply)
  const inbox = async (n, seen = null) =>
    (await db.query('select discussion_inbox(1,$1,$2) items', [uid(n), seen])).rows[0].items
  assert.equal((await rpc(1, 1))[1].rootId, msg.id)
  assert.deepEqual(await inbox(1), [])
  await assert.rejects(rpc(1, 1, { ...reply, replyTo: crypto.randomUUID(), id: crypto.randomUUID() }))
  await assert.rejects(rpc(1, 1, { ...reply, id: crypto.randomUUID(), mentions: [2] }))
  await as(2)
  const reminders = await inbox(2)
  assert.equal(reminders.length, 1)
  assert.equal(reminders[0].id, reply.id)
  assert.equal(reminders[0].readAt, null)
  await rpc(2, 1, { ...msg, id: crypto.randomUUID(), replyTo: reply.id })
  assert.equal((await rpc(2, 1))[2].rootId, msg.id)
  assert.ok((await inbox(2, [reply.id]))[0].readAt)
  await as(1)
  assert.equal((await inbox(1))[0].readAt, null)
  assert.equal((await db.query('select planning_workspace(1) w')).rows[0].w.planning.revision, 3)
  assert.deepEqual((await db.query('select planning_workspace(1) w')).rows[0].w.planning.handoffs, [])
  console.log('C2–3 dedup, reply root, scoped read, no signature')
  await as(2)
  const q = {
    id: 'domestic',
    revision: 0,
    question: '上限',
    impact: '国内',
    suggestion: '三次',
    required: true,
    sources: [
      { requirementId: 1, commentId: msg.id },
      { requirementId: 1, commentId: reply.id },
    ],
  }
  const plan = async (action, question, expectedRound, key = crypto.randomUUID()) => {
    const w = (await db.query('select planning_workspace(1) w')).rows[0].w
    await db.query('select workspace_command(1,$1,$2,$3)', [
      w.planning.revision,
      key,
      {
        kind: 'handoff',
        requirementId: 1,
        expectedRound,
        summary: '核对',
        questions: [question],
        action,
        reason: '补充',
      },
    ])
    return (await db.query('select planning_workspace(1) w')).rows[0].w.planning.handoffs.at(-1)
  }
  await assert.rejects(plan('submit', { ...q, sources: [{ requirementId: 2, commentId: msg.id }] }, 0))
  const posted = await plan('submit', q, 0, 'quote')
  assert.deepEqual(posted.questions[0].sources, q.sources)
  assert.deepEqual(await plan('submit', q, 0, 'quote'), posted)
  await as(1)
  await plan('return', { ...q, revision: 1 }, 1)
  await as(2)
  await plan('submit', { ...q, revision: 1, question: '每笔额外上限' }, 1)
  const answer = { ...q, revision: 2, question: '每笔额外上限', answer: '三次' }
  await assert.rejects(plan('confirm', answer, 2))
  await as(1)
  await assert.rejects(plan('confirm', { ...answer, sources: [] }, 2))
  await plan('confirm', answer, 2)
  await as(2)
  const continued = await plan('continue', answer, 2)
  assert.deepEqual(continued.questions[0].sources, q.sources)
  assert.equal(continued.questions[0].answerActorId, 1)
  console.log('C4 references through return, revise, confirm, continue')
  await as(1)
  const work = async (c) => {
    const w = (await db.query('select planning_workspace(1) w')).rows[0].w
    return (await db.query('select workspace_command(1,$1,$2,$3) id', [w.planning.revision, crypto.randomUUID(), c])).rows[0]
      .id
  }
  const parentRev = (await db.query('select planning_workspace(1) w')).rows[0].w.requirements.find((r) => r.id === 1).revision
  const child = await work({ kind: 'child', input: { parentId: 1, title: '子任务', parentRevision: parentRev } })
  const cm = { id: crypto.randomUUID(), body: '仅用于子任务' }
  await rpc(1, child, cm)
  await assert.rejects(rpc(1, 1, { ...cm, id: crypto.randomUUID(), replyTo: cm.id }))
  assert.equal((await rpc(1, 1)).length, 3)
  const version = { id: 0, name: 'V1', state: 'open', health: 'on_track', startDate: '', releaseDate: '', description: '' }
  const vid = await work({ kind: 'version', version })
  await work({ kind: 'batch', ids: [1], versionId: vid })
  await work({ kind: 'order', placements: [{ id: vid, state: 'released' }] })
  await assert.rejects(rpc(1, child, { ...cm, id: crypto.randomUUID() }))
  assert.equal((await rpc(1, child))[0].id, cm.id)
  await work({ kind: 'depart', actorId: 5, replacementId: 0, date: '2026-12-17', transferAssignments: false })
  await work({ kind: 'order', placements: [{ id: vid, state: 'open' }] })
  await rpc(1, child, { ...cm, id: crypto.randomUUID() })
  await assert.rejects(rpc(1, 1, { ...reply, id: crypto.randomUUID() }))
  assert.equal((await rpc(1, 1))[0].authorId, 5)
  await as(2)
  await assert.rejects(rpc(2, 1))
  await assert.rejects(inbox(2))
  assert.deepEqual((await db.query('select * from discussion_notifications')).rows, [])
  console.log('C5 restricted after departure, child isolation and release/reopen passed')
  await as(3)
  await assert.rejects(rpc(3, 1))
  assert.equal((await db.query('select * from requirement_comments')).rows.length, 0)
  console.log('C1 persisted, idempotent, scoped to authenticated human')
} finally {
  await db.close()
}
