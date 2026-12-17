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
  const rid = await send({ kind: 'issue', input: req })
  const q = {
    id: 'testq',
    revision: 0,
    required: true,
    question: '额外重试上限',
    impact: '退款服务',
    suggestion: '3次',
  }
  const h = { kind: 'handoff', action: 'submit', expectedRound: 0, requirementId: rid, summary: '退款', questions: [q] }
  await send(h)
  const r = (await read()).requirements.find((x) => x.id === rid)
  await send({ kind: 'issue', input: { ...req, id: rid, scope: '含跨境订单', revision: r.revision } })
  await as(1)
  const before = await read()
  let stale = false
  try {
    await send({ ...h, action: 'confirm', expectedRound: 1, questions: [{ ...q, revision: 1, answer: '仅国内 3 次' }] })
  } catch (e) {
    assert.match(e.message, /已变更/)
    stale = true
    console.log('scope confirmation rejected:', e.message)
  }
  const after = await read()
  console.log(
    'R1',
    before.requirements.find((x) => x.id === rid).scope,
    after.planning.handoffs.at(-1).snapshot,
    after.planning.handoffs.at(-1).status,
  )
  assert.ok(stale, 'accepted stale confirmation')
  assert.deepEqual(before, after)
  const current = async (id) => (await read()).requirements.find((x) => x.id === id)
  const submitted = async () => (await read()).planning.handoffs.at(-1)
  const issue = (input) => send({ kind: 'issue', input })
  const revise = async () => {
    const old = await submitted()
    return send({ ...h, expectedRound: old.revision, questions: old.questions })
  }
  await assert.rejects(issue({ ...req, id: rid, revision: r.revision }), /修订冲突/)
  await assert.rejects(issue({ ...req, id: rid }), /重新读取/)
  assert.equal((await current(rid)).scope, '含跨境订单')
  await as(2)
  const childId = await issue({ ...req, title: '子项', parentId: rid, scope: '线下' })
  await revise()
  await as(1)
  const answer = {
    ...h,
    action: 'confirm',
    expectedRound: 2,
    questions: [{ ...(await submitted()).questions[0], answer: '跨境 1 次' }],
  }
  await send({ ...answer, action: 'draft' })
  const oldChild = await current(childId)
  await issue({ ...req, id: childId, title: '子项', parentId: rid, revision: oldChild.revision, scope: '线上及线下' })
  await assert.rejects(send(answer), /已变更/)
  await as(2)
  await revise()
  const resubmitted = await submitted()
  assert.equal(JSON.parse(resubmitted.snapshot).children[0].scope, '线上及线下')
  assert.equal(resubmitted.questions[0].answerState, 'invalid')
  assert.equal(resubmitted.questions[0].previousSource.state, 'draft')
  await as(1)
  const version = {
    id: 0,
    name: 'V1',
    state: 'open',
    health: 'on_track',
    description: '',
    startDate: '2027-01-01',
    releaseDate: '2027-01-10',
  }
  const vid = await send({ kind: 'version', version })
  await send({ kind: 'batch', ids: [rid], versionId: vid })
  const changeVersion = async (state) =>
    send({
      kind: 'version',
      version: { ...version, id: vid, state, revision: (await read()).versions.find((v) => v.id === vid).revision },
    })
  const confirm = { ...answer, expectedRound: 3, questions: [{ ...resubmitted.questions[0], answer: '允许一次' }] }
  await changeVersion('released')
  const frozen = await read()
  await assert.rejects(send(confirm), /已发布/)
  assert.deepEqual(await read(), frozen)
  await changeVersion('open')
  assert.deepEqual(await submitted(), resubmitted)
  await send(confirm)
  assert.equal((await read()).planning.handoffs.filter((x) => x.status === 'confirmed').length, 1)
  await issue({ ...req, id: rid, versionId: vid, revision: (await current(rid)).revision, scope: '再扩大范围' })
  await as(2)
  await assert.rejects(send({ ...h, action: 'continue', expectedRound: 3 }), /已变更/)
  await revise()
  assert.equal((await submitted()).questions[0].previousSource.state, 'confirmed')
  await as(1)
  const v2 = await send({ kind: 'version', version: { ...version, name: 'V2' } })
  const v3 = await send({ kind: 'version', version: { ...version, name: 'V3' } })
  const save = [vid, v2, v3].map((versionId, index) => ({
    id: 0,
    role: '研发',
    actorId: 5,
    versionId,
    percent: index === 0 ? 60 : 50,
    startDate: index === 2 ? '2027-01-06' : '2027-01-01',
    endDate: index === 1 ? '2027-01-05' : '2027-01-10',
  }))
  const assignment = { kind: 'assign', save, remove: [] }
  await assert.rejects(send(assignment), /跨版本投入/)
  await send({ ...assignment, confirmOverload: true })
  const sources = (await read()).planning.assignments
  assert.deepEqual(
    sources.map((a) => [a.versionId, a.startDate, a.endDate, a.percent]),
    save.map((a) => [a.versionId, a.startDate, a.endDate, a.percent]),
  )
  console.log(
    'PASS: stale/missing revision, parent and child scopes, draft and signed provenance, publish/freeze/reopen, capacity sources',
  )
} catch (e) {
  console.error('SETUP ERROR', e.message, e.detail, e.where)
  process.exitCode = 2
} finally {
  await db.close()
}
