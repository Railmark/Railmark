// PGlite regression for Phase 1-C write-path convergence (entity revisions, freeze checks, atomic project order).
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
  for (const file of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    if (file.startsWith('202612160002')) await db.exec(sql('tests/postgres/legacy.sql'))
    await db.exec(sql('supabase/migrations/' + file))
  }
  await db.exec(sql('tests/postgres/acceptance.sql').split("select workspace_command(1,3,'s'")[0])
  const uid = (n) => '00000000-0000-0000-0000-00000000000' + n
  const as = (n) => db.exec("set request.jwt.claim.sub='" + uid(n) + "'")
  const read = async () => (await db.query('select planning_workspace(1) w')).rows[0].w
  const run = async (cmd, expected = null, key = crypto.randomUUID()) =>
    (await db.query('select workspace_command(1,$1,$2,$3) id', [expected, key, cmd])).rows[0].id

  await as(1)
  const vid = await run({
    kind: 'version',
    version: { id: 0, name: 'V-Conv', state: 'open', health: 'on_track', startDate: '', releaseDate: '', description: '' },
  })
  let ws = await read()
  const v0 = ws.versions.find((v) => v.id === vid)
  assert.equal(v0.revision, 1)

  // Missing or stale version revision must fail for pin / health.
  await assert.rejects(run({ kind: 'pin', id: vid, pinned: true }), /版本修订冲突/)
  await assert.rejects(run({ kind: 'health', id: vid, health: 'at_risk', revision: 99 }), /版本修订冲突/)
  await run({ kind: 'pin', id: vid, pinned: true, revision: v0.revision })
  await assert.rejects(run({ kind: 'pin', id: vid, pinned: false, revision: v0.revision }), /版本修订冲突/)
  ws = await read()
  const v1 = ws.versions.find((v) => v.id === vid)
  assert.equal(v1.pinned, true)
  assert.equal(v1.revision, v0.revision + 1)
  await run({ kind: 'health', id: vid, health: 'at_risk', revision: v1.revision })

  // Requirement state / delivery / child / delete / workflow_id update & reset must enforce revision.
  const wfId = (await db.query("insert into team_workflows(team_id,name) values(1,'默认流') returning id")).rows[0].id
  const proj1 = (await db.query("insert into projects(team_id,name,sort_order) values(1,'Web',1) returning id")).rows[0].id
  const proj2 = (await db.query("insert into projects(team_id,name,sort_order) values(1,'API',2) returning id")).rows[0].id
  const baseIssue = {
    id: 0, versionId: vid, parentId: 0, title: '并发冲突测试', category: 'business', direction: '',
    state: 'todo', priority: 'medium', assignee: '', labels: [], squadId: 0, workflowId: 0,
    background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '',
    projects: [{ projectId: proj1, group: 'frontend', state: 'todo', branch: 'feat/a', baseBranch: 'main', pushTarget: '' }],
  }
  const rid = await run({ kind: 'issue', input: baseIssue })
  ws = await read()
  let req = ws.requirements.find((r) => r.id === rid)
  assert.equal(req.revision, 1)

  // Updating an existing requirement persists workflow_id and resets it back to null via both issue and meta.
  await run({ kind: 'issue', input: { ...baseIssue, id: rid, revision: req.revision, workflowId: wfId } })
  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  assert.equal(req.workflow_id, wfId)
  await run({ kind: 'meta', input: { id: rid, priority: req.priority, labels: req.labels, squadId: 0, workflowId: 0, assignee: '', revision: req.revision } })
  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  assert.equal(req.workflow_id, null)
  await run({ kind: 'meta', input: { id: rid, priority: req.priority, labels: req.labels, squadId: 0, workflowId: wfId, assignee: '', revision: req.revision } })
  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  assert.equal(req.workflow_id, wfId)
  await run({ kind: 'issue', input: { ...baseIssue, id: rid, revision: req.revision, workflowId: 0 } })
  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  assert.equal(req.workflow_id, null)

  await assert.rejects(run({ kind: 'state', input: { id: rid, state: 'in_progress' } }), /请重新读取需求/)
  await run({ kind: 'state', input: { id: rid, state: 'in_progress', revision: req.revision } })
  await assert.rejects(run({ kind: 'state', input: { id: rid, state: 'done', revision: req.revision } }), /需求修订冲突/)

  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  await assert.rejects(
    run({ kind: 'delivery', input: { id: rid, projectId: proj1, group: 'frontend', branch: 'feat/b', revision: 1 } }),
    /需求修订冲突/,
  )
  await run({ kind: 'delivery', input: { id: rid, projectId: proj1, group: 'frontend', branch: 'feat/b', revision: req.revision } })

  ws = await read()
  req = ws.requirements.find((r) => r.id === rid)
  await assert.rejects(run({ kind: 'child', input: { parentId: rid, title: '子项', parentRevision: 1 } }), /需求修订冲突/)
  const childId = await run({ kind: 'child', input: { parentId: rid, title: '子项', parentRevision: req.revision } })
  ws = await read()
  const parentAfterChild = ws.requirements.find((r) => r.id === rid)
  assert.equal(parentAfterChild.revision, req.revision + 1)

  // Stale deleteIssue rejected; child blocks delete; friendly error when comment exists.
  const child = ws.requirements.find((r) => r.id === childId)
  await assert.rejects(
    run({ kind: 'deleteIssue', input: { id: childId, logs: 1, deliveries: 0, revision: 99 } }),
    /需求修订冲突/,
  )
  await db.query('select discussion(1,$1,$2,$3)', [uid(1), childId, { id: crypto.randomUUID(), body: '保留证据' }])
  await assert.rejects(
    run({ kind: 'deleteIssue', input: { id: childId, logs: 1, deliveries: 0, revision: child.revision } }),
    /评论记录/,
  )

  // Canceled parent rejects child creation.
  await run({ kind: 'state', input: { id: rid, state: 'canceled', revision: parentAfterChild.revision } })
  ws = await read()
  const canceledParent = ws.requirements.find((r) => r.id === rid)
  await assert.rejects(
    run({ kind: 'child', input: { parentId: rid, title: '已取消子项', parentRevision: canceledParent.revision } }),
    /已取消/,
  )

  // Released version rejects pin / health even with fresh revision.
  await run({ kind: 'order', placements: ws.versions.map((v) => ({ id: v.id, state: v.id === vid ? 'released' : v.state })) }, ws.planning.revision)
  ws = await read()
  const releasedV = ws.versions.find((v) => v.id === vid)
  await assert.rejects(run({ kind: 'pin', id: vid, pinned: false, revision: releasedV.revision }), /重新打开/)
  await assert.rejects(run({ kind: 'health', id: vid, health: 'on_track', revision: releasedV.revision }), /重新打开/)

  // Atomic reorderProjects validates completeness and updates order cleanly.
  await assert.rejects(run({ kind: 'reorderProjects', ids: [proj1] }), /项目列表已变化/)
  await run({ kind: 'reorderProjects', ids: [proj2, proj1] })
  ws = await read()
  assert.deepEqual(ws.projects.map((p) => p.id), [proj2, proj1])

  // removeProject rejects non-admin and in-use projects, removes unused ones, and bumps planning_revision.
  await as(2)
  await assert.rejects(run({ kind: 'removeProject', id: proj2 }), /仅管理员/)
  await as(1)
  await assert.rejects(run({ kind: 'removeProject', id: proj1 }), /仍有需求在用/)
  const revBeforeRemove = ws.planning.revision
  await run({ kind: 'removeProject', id: proj2 })
  ws = await read()
  assert.deepEqual(ws.projects.map((p) => p.id), [proj1])
  assert.equal(ws.planning.revision, revBeforeRemove + 1)

  console.log('Phase 1-C PostgreSQL write-path convergence checks passed')
} finally {
  await db.close()
}
