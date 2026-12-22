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
  const createVersion = async (name) =>
    send({
      kind: 'version',
      version: { id: 0, name, state: 'open', health: 'on_track', description: '', startDate: '', releaseDate: '' },
    })
  const change = async (vid, state) => {
    const v = (await read()).versions.find((x) => x.id === vid)
    return send({
      kind: 'version',
      version: {
        id: vid,
        name: v.name,
        state,
        health: 'on_track',
        description: '',
        startDate: '',
        releaseDate: '',
        revision: v.revision,
      },
    })
  }
  const versions = [await createVersion('Normal'), await createVersion('Done'), await createVersion('Freeze')]
  const cases = []
  const make = async (vid, title) => {
    await as(2)
    const id = await send({
      kind: 'issue',
      input: { ...req, scope: '', implementation: '', acceptance: '', title, versionId: vid },
    })
    const q = { id: 'q' + id, question: '重试次数', required: true, revision: 0 }
    await send({
      kind: 'handoff',
      action: 'submit',
      requirementId: id,
      expectedRound: 0,
      summary: '核对重试规则',
      questions: [q],
    })
    return { id, q }
  }
  const { id, q } = await make(0, '仅国内用户退款重试')
  const rev = (await read()).requirements.find((x) => x.id === id).revision
  await send({
    kind: 'issue',
    input: { ...req, scope: '', implementation: '', acceptance: '', title: '仅跨境用户退款重试', id, revision: rev },
  })
  await as(1)
  const confirm = ({ id, q }) =>
    send({
      kind: 'handoff',
      action: 'confirm',
      requirementId: id,
      expectedRound: 1,
      questions: [{ ...q, revision: 1, answer: '国内三次' }],
    })
  let confirmed = false
  try {
    await confirm({ id, q })
    confirmed = true
  } catch (e) {
    assert.match(e.message, /标题.*变更/)
    console.log('J', e.message)
  }
  console.log('J title change', confirmed ? 'accepted' : 'refused')
  for (const vid of versions) {
    const row = await make(vid, '申请' + vid)
    await as(1)
    await confirm(row)
    cases.push(row.id)
  }
  const rev1 = (await read()).requirements.find((r) => r.id === cases[1]).revision
  await send({ kind: 'state', input: { id: cases[1], state: 'done', revision: rev1 } })
  await change(versions[2], 'released')
  const timeline = (data, id) => data.planning.handoffs.filter((h) => h.requirementId === id)
  const frozenHistory = timeline(await read(), cases[2])
  const frozenItem = (await read()).requirements.find((r) => r.id === cases[2])
  await db.exec('begin')
  await send({ kind: 'depart', actorId: 5, replacementId: 0, date: '2026-12-17', transferAssignments: false })
  assert.deepEqual(timeline(await read(), cases[2]), frozenHistory)
  await change(versions[2], 'open')
  for (const rid of cases) {
    const history = timeline(await read(), rid)
    const pending = history.at(-1)
    assert.equal(pending.status, 'transfer')
    assert.equal(pending.engineerId, 0)
    assert.equal(pending.resumeStatus, 'confirmed')
    assert.deepEqual(pending.questions, history.at(-2).questions)
    await send({
      kind: 'handoff',
      action: 'transfer',
      reason: '指定接收',
      requirementId: rid,
      expectedRound: 1,
      productActorId: 1,
      engineerId: 1,
    })
    const restored = timeline(await read(), rid).at(-1)
    assert.equal(restored.status, 'confirmed')
    assert.deepEqual(restored.questions, pending.questions)
    await send({ kind: 'handoff', action: 'continue', requirementId: rid, expectedRound: 1 })
  }
  await db.exec('rollback')
  console.log('G no successor: transfer and manual continuation preserved signed decisions')
  await send({ kind: 'depart', actorId: 5, replacementId: 1, date: '2026-12-17', transferAssignments: false })
  assert.deepEqual(
    (await read()).requirements.find((r) => r.id === cases[2]),
    frozenItem,
  )
  assert.deepEqual(timeline(await read(), cases[2]), frozenHistory)
  await change(versions[2], 'open')
  const first = await read()
  await change(versions[2], 'released')
  await change(versions[2], 'open')
  const result = await read()
  assert.deepEqual(timeline(result, cases[2]), timeline(first, cases[2]))
  assert.deepEqual(timeline(result, cases[2]).slice(0, -1), frozenHistory)
  for (const rid of cases.slice(1)) {
    assert.equal(result.requirements.find((r) => r.id === rid).assignee_actor_id, 5)
    const history = timeline(result, rid)
    assert.equal(history.at(-1).engineerId, 1)
    assert.deepEqual(history.at(-1).questions, history.at(-2).questions)
    assert.equal(history.at(-2).actorId, 1)
  }
  const disabled = !(await db.query('select enabled from team_actors where id=5')).rows[0].enabled
  let errors = 0
  for (const id of cases) {
    const last = result.planning.handoffs.findLast((h) => h.requirementId === id)
    let handled = false
    try {
      await send({ kind: 'handoff', action: 'continue', requirementId: id, expectedRound: 1 })
      handled = true
    } catch (e) {
      console.log('G rejected', id, e.message)
    }
    console.log('G', id, { disabled, recipient: last.engineerId, status: last.status, replacementContinued: handled })
    if (!handled && last.status !== 'transfer') errors++
  }
  assert.equal(disabled, true)
  const closed = timeline(await read(), cases[0])
  const item = (await read()).requirements.find((r) => r.id === cases[0])
  await send({
    kind: 'issue',
    input: {
      ...req,
      id: item.id,
      revision: item.revision,
      versionId: versions[0],
      title: item.title,
      assigneeActorId: 1,
      assignee: item.assignee,
      engineerId: 1,
      scope: '新范围',
    },
  })
  assert.deepEqual(timeline(await read(), item.id), closed)
  assert.equal(closed.at(-1).status, 'continued')
  assert.equal(JSON.parse(closed.at(-1).snapshot).title, item.title)
  console.log('H change after continuation: no signature changes or extra tasks')
  assert.equal(errors, 0, 'handoffs point to an inactive engineer')
  assert.equal(confirmed, false, 'accepted stale title')
} catch (e) {
  console.error(e.message, e.where ?? '')
  process.exitCode = 1
} finally {
  await db.close()
}
