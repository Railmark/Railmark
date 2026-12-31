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
  const start = sql('tests/postgres/acceptance.sql').split("select workspace_command(1,null,'r'")[0]
  await db.exec(start)
  const as = (i) => db.exec("set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000" + i + "'")
  let step = 0
  const read = async () => (await db.query('select planning_workspace(1) as w')).rows[0].w
  const send = async (obj) =>
    (
      await db.query('select workspace_command(1,$1,$2,$3) result', [
        (await read()).planning.revision,
        'case-' + ++step,
        JSON.stringify(obj),
      ])
    ).rows[0].result
  const req = {
    id: 0,
    parentId: 0,
    versionId: 0,
    title: '退款',
    category: 'business',
    state: 'todo',
    direction: '',
    priority: 'medium',
    assignee: '小林',
    assigneeActorId: 5,
    productActorId: 1,
    engineerId: 5,
    labels: [],
    projects: [],
    background: '',
    scope: '仅国内零售',
    acceptance: '退款失败允许再次提交',
    implementation: '重试入口',
    sourceUrl: '',
  }
  await as(1)
  const v = {
    id: 0,
    name: '结算V1',
    state: 'open',
    health: 'on_track',
    description: '',
    startDate: '',
    releaseDate: '',
    ownerId: 5,
  }
  const vid = await send({ kind: 'version', version: v })
  const current = async () => (await read()).versions.find((x) => x.id === vid)
  const change = async (state) => {
    const row = await current()
    return send({ kind: 'version', version: { ...v, id: vid, state, ownerId: row.owner_id, revision: row.revision } })
  }
  await as(2)
  const rid = await send({ kind: 'issue', input: { ...req, versionId: vid } })
  const q = { id: 'q', question: '重试次数', required: true, revision: 0 }
  await send({
    kind: 'handoff',
    action: 'submit',
    requirementId: rid,
    expectedRound: 0,
    summary: '核对重试规则',
    questions: [q],
  })
  await as(1)
  await send({
    kind: 'handoff',
    action: 'confirm',
    requirementId: rid,
    expectedRound: 1,
    questions: [{ ...q, revision: 1, answer: '国内三次' }],
  })
  const inbox = async (seen = null) => (await db.query('select personal_inbox(1,auth.uid(),$1) items', [seen])).rows[0].items
  await as(2)
  const beforeFreeze = await inbox(['handoff:' + rid + ':1:confirmed:2'])
  assert.equal(beforeFreeze.unread, 0)
  await as(1)
  await change('released')
  await change('open')
  await as(2)
  assert.deepEqual(await inbox(), beforeFreeze)
  await as(1)
  await change('released')
  await send({ kind: 'depart', actorId: 5, replacementId: 1, date: '2026-12-17', transferAssignments: false })
  const last = async () => (await read()).planning.handoffs.at(-1)
  await db.exec('begin')
  let errors = 0
  try {
    await change('open')
    console.log('editor ok', await current())
  } catch (e) {
    console.log('editor rejected:', e.message)
    errors++
  }
  await db.exec('rollback')
  console.log('before order', (await current()).state, (await current()).owner_id)
  await send({ kind: 'order', placements: [{ id: vid, state: 'open' }] })
  const row = await current(),
    h = await last()
  console.log('after order', {
    versionState: row.state,
    owner: row.owner_id,
    receiver: h.engineerId,
    disabled: 5,
    confirmedBy: h.questions[0].answerActorId,
  })
  assert.equal(h.engineerId, 1)
  assert.equal(h.status, 'confirmed')
  assert.equal((await inbox()).events[0].id, 'handoff:' + rid + ':1:confirmed:3')
  assert.equal((await inbox()).unread, 1)
  if (row.owner_id === 5) errors++
  assert.equal(errors, 0, 'inconsistent version owner on reopen')
} catch (e) {
  console.error(e.message, e.where ?? '')
  process.exitCode = 1
} finally {
  await db.close()
}
