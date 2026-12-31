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
  const personal = async (n, seen = null, cursor = null, size = null, team = 1) =>
    (await db.query('select personal_inbox($1,$2,$3,$4,$5) items', [team, uid(n), seen, cursor, size])).rows[0].items
  assert.equal((await rpc(1, 1))[1].rootId, msg.id)
  assert.deepEqual(await inbox(1), [])
  await assert.rejects(rpc(1, 1, { ...reply, replyTo: crypto.randomUUID(), id: crypto.randomUUID() }))
  await assert.rejects(rpc(1, 1, { ...reply, id: crypto.randomUUID(), mentions: [2] }))
  await as(2)
  const reminders = await inbox(2)
  assert.equal(reminders.length, 1)
  assert.equal(reminders[0].id, reply.id)
  assert.equal(reminders[0].readAt, null)
  assert.ok(reminders[0].mentioned && reminders[0].repliedToMe)
  await rpc(2, 1, { ...msg, id: crypto.randomUUID(), replyTo: reply.id })
  assert.equal((await rpc(2, 1))[2].rootId, msg.id)
  assert.ok((await inbox(2, [reply.id]))[0].readAt)
  await as(1)
  assert.equal((await inbox(1))[0].readAt, null)
  assert.ok((await inbox(1))[0].repliedToMe && !(await inbox(1))[0].mentioned)
  await assert.rejects(personal(2))
  await assert.rejects(personal(1, null, null, null, 2))
  await assert.rejects(db.exec('select * from private.inbox_entries'))
  await assert.rejects(db.exec('delete from personal_inbox_updates'))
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
  assert.equal((await personal(2)).total, 0)
  await assert.rejects(personal(2, ['handoff:1:1:product:1']))
  await as(1)
  const productOne = 'handoff:1:1:product:1'
  assert.equal((await personal(1)).events[0].id, productOne)
  await db.exec("begin; select create_team_with_owner('另一团队','ALT','小周')")
  assert.deepEqual((await personal(1, null, null, null, 2)).events, [])
  await assert.rejects(personal(1, [productOne], null, null, 2))
  await db.exec('rollback')
  await assert.rejects(personal(1, [productOne, 'missing']))
  assert.equal((await personal(1)).unread, 1)
  await db.exec('begin')
  await plan('draft', { ...q, revision: 1 }, 1)
  assert.equal((await personal(1)).total, 1)
  assert.equal((await personal(1)).unread, 1)
  await db.exec('rollback')
  await db.exec("begin; reset role; update requirements set title='退款改稿' where id=1; set role authenticated")
  assert.equal((await personal(1)).events[0].outcome, 'superseded')
  await as(2)
  assert.equal((await personal(2)).events[0].id, 'handoff:1:1:stale:1')
  await db.exec("reset role; update requirements set title='再次改稿' where id=1; set role authenticated")
  assert.equal((await personal(2)).total, 1)
  await db.exec('rollback')
  await as(1)
  const [firstRead] = (await personal(1, [productOne])).events
  assert.ok(firstRead.readAt)
  assert.equal((await personal(1, [productOne])).events[0].readAt, firstRead.readAt)
  await plan('return', { ...q, revision: 1 }, 1)
  assert.equal((await personal(1)).events[0].outcome, 'rejected')
  await as(2)
  const returned = await personal(2)
  assert.equal(returned.total, 1)
  assert.equal(returned.events[0].id, 'handoff:1:1:returned:2')
  await plan('submit', { ...q, revision: 1, question: '每笔额外上限' }, 1)
  assert.equal((await personal(2)).unread, 0)
  const answer = { ...q, revision: 2, question: '每笔额外上限', answer: '三次' }
  await assert.rejects(plan('confirm', answer, 2))
  await as(1)
  const firstPage = await personal(1, null, null, 1)
  assert.equal(firstPage.total, 2)
  assert.equal(firstPage.unread, 1)
  assert.equal(firstPage.events.length, 1)
  assert.equal(firstPage.events[0].id, 'handoff:1:2:product:1')
  assert.ok(firstPage.nextBeforeSeq)
  const lastPage = await personal(1, null, firstPage.nextBeforeSeq, 1)
  assert.equal(lastPage.events[0].id, productOne)
  assert.equal(lastPage.nextBeforeSeq, null)
  await assert.rejects(plan('confirm', { ...answer, sources: [] }, 2))
  await plan('confirm', answer, 2)
  assert.equal((await personal(1)).unread, 0)
  await as(2)
  assert.equal((await personal(2)).events[0].id, 'handoff:1:2:confirmed:2')
  const continued = await plan('continue', answer, 2)
  assert.equal((await personal(2)).unread, 0)
  // Reapplying the upgrade cannot duplicate active items or invalidate old reads.
  const beforeUpgrade = await personal(2)
  await db.exec('reset role')
  for (const file of readdirSync('supabase/migrations').filter(f => /^20261231000[123]_.*inbox/.test(f)).sort()) {
    await db.exec(sql('supabase/migrations/' + file))
  }
  await db.exec('set role authenticated')
  assert.deepEqual(await personal(2), beforeUpgrade)
  assert.ok((await inbox(2)).find(row => row.id === reply.id).readAt)
  assert.equal((await db.query('select count(*)::int n from personal_inbox_updates')).rows[0].n, 1)
  console.log('I2–I6 scoped receipts, paging, draft, stale, return, confirmation, retry and upgrade passed')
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
  const anchor = [{ blockId:'p-1', text:'三次', before:'最多', after:'', start:2 }]
  const frozen = { id:crypto.randomUUID(), body:'还能评审吗', anchor, botMentions:[2] }
  await rpc(1, child, frozen)
  await assert.rejects(rpc(1, child, { ...frozen, anchor:[] }))
  await assert.rejects(rpc(1, child, { ...frozen, id:crypto.randomUUID(), botMentions:[5] }))
  await assert.rejects(rpc(1, child, { ...frozen, id:crypto.randomUUID(), replyTo:cm.id }))
  const root = (await rpc(1,child)).at(-1)
  assert.deepEqual(root.anchor, anchor)
  assert.deepEqual(root.botMentions, [2])
  assert.equal(root.mine, true)
  assert.equal(root.authorKind,'human')
  const resolve = {id:frozen.id,resolved:true}
  await rpc(1,child,resolve)
  await rpc(1,child,resolve)
  const reopened = (await rpc(1,child,{...resolve,resolved:false})).at(-1)
  assert.equal(reopened.resolvedAt,null)
  assert.equal(reopened.resolutions.length,2)
  await db.exec("reset role; insert into team_members(team_id,user_id) values(1,'" + uid(3) + "'); set role authenticated")
  await as(3)
  await assert.rejects(rpc(3,child,resolve))
  const unbound = { id:crypto.randomUUID(), body:'未绑定席位', authorKind:'bot', authorId:2, mentions:[1] }
  const added = (await rpc(3,child,unbound)).at(-1)
  assert.equal(added.authorKind,'human')
  assert.equal(added.authorId,0)
  assert.ok(added.mine && added.canResolve)
  await as(1)
  assert.equal((await inbox(1))[0].id,unbound.id)
  await rpc(1,child,{id:crypto.randomUUID(),body:'回复',replyTo:unbound.id})
  await as(3)
  assert.equal((await inbox(3))[0].excerpt,'回复')
  assert.ok((await inbox(3))[0].repliedToMe)
  assert.equal((await personal(3)).total, 0)
  await rpc(3, child, {id:crypto.randomUUID(),body:'回复小周并提及小林',replyTo:cm.id,mentions:[5]})
  await as(2)
  const [mention] = await inbox(2)
  assert.ok(mention.mentioned && !mention.repliedToMe)
  await as(3)
  await rpc(3,child,{id:unbound.id,resolved:true})
  await db.exec("reset role; delete from team_members where user_id='" + uid(3) + "'; set role authenticated")
  await assert.rejects(rpc(3,child))
  await as(1)
  assert.equal((await rpc(1, child))[0].id, cm.id)
  await work({ kind: 'depart', actorId: 5, replacementId: 0, date: '2026-12-17', transferAssignments: false })
  await work({ kind: 'order', placements: [{ id: vid, state: 'open' }] })
  await rpc(1, child, { ...cm, id: crypto.randomUUID() })
  await assert.rejects(rpc(1, 1, { ...reply, id: crypto.randomUUID() }))
  assert.equal((await rpc(1, 1))[0].authorId, 5)
  await as(2)
  await assert.rejects(rpc(2, 1))
  await assert.rejects(inbox(2))
  await assert.rejects(personal(2))
  await assert.rejects(personal(2, ['handoff:1:2:confirmed:2']))
  assert.deepEqual((await db.query('select * from personal_inbox_updates')).rows, [])
  assert.deepEqual((await db.query('select * from discussion_notifications')).rows, [])
  console.log('C5 restricted after departure, child isolation and release/reopen passed')
  await as(3)
  await assert.rejects(rpc(3, 1))
  assert.equal((await db.query('select * from requirement_comments')).rows.length, 0)
  console.log('C1 persisted, idempotent, scoped to authenticated human')
} finally {
  await db.close()
}
