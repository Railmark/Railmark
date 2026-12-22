// Isolated live Supabase dual-account + Realtime + concurrency + revocation E2E verifier.
// NEVER reads .env or NEXT_PUBLIC_*; runs ONLY when explicitly opted in via RAILMARK_LIVE_SUPABASE_E2E=1.
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

function requireEnv(name) {
  const val = process.env[name]?.trim()
  if (!val) throw new Error(`Missing required isolated test env var: ${name}`)
  return val
}

if (process.env.RAILMARK_LIVE_SUPABASE_E2E !== '1') {
  console.log('Skipped: set RAILMARK_LIVE_SUPABASE_E2E=1 with dedicated RAILMARK_TEST_SUPABASE_* env vars to run.')
  process.exit(0)
}

const url = requireEnv('RAILMARK_TEST_SUPABASE_URL')
const anonKey = requireEnv('RAILMARK_TEST_SUPABASE_PUBLISHABLE_KEY')
const serviceKey = requireEnv('RAILMARK_TEST_SUPABASE_SERVICE_ROLE_KEY')
const emailA = requireEnv('RAILMARK_TEST_USER_A_EMAIL')
const passA = requireEnv('RAILMARK_TEST_USER_A_PASSWORD')
const emailB = requireEnv('RAILMARK_TEST_USER_B_EMAIL')
const passB = requireEnv('RAILMARK_TEST_USER_B_PASSWORD')

if (process.env.RAILMARK_PROD_SUPABASE_URL && url === process.env.RAILMARK_PROD_SUPABASE_URL) {
  throw new Error('Refusing to run against RAILMARK_PROD_SUPABASE_URL')
}

const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const admin = createClient(url, serviceKey, opts)
const clientA = createClient(url, anonKey, opts)
const clientB = createClient(url, anonKey, opts)

const runId = `rm-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
let teamId = 0
const channels = []

function waitFor(predicate, label, timeoutMs = 12000) {
  const { promise, resolve, reject } = Promise.withResolvers()
  const start = Date.now()
  const timer = setInterval(() => {
    const val = predicate()
    if (val) { clearInterval(timer); resolve(val) }
    else if (Date.now() - start > timeoutMs) { clearInterval(timer); reject(new Error(`Timed out waiting for ${label}`)) }
  }, 150)
  return promise
}

function subscribeTable(client, name, table, filter, onEvent) {
  const { promise, resolve, reject } = Promise.withResolvers()
  const ch = client.channel(`${runId}-${name}`)
    .on('postgres_changes', { event: '*', schema: 'public', table, filter }, onEvent)
    .subscribe((status, err) => {
      if (status === 'SUBSCRIBED') resolve(ch)
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(`${name}: ${status}`))
    })
  channels.push({ client, ch })
  return promise
}

const rpc = async (client, fn, params) => {
  const { data, error } = await client.rpc(fn, params)
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data
}

try {
  const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA })
  if (errA || !authA.user) throw errA ?? new Error('User A sign-in failed')
  const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB })
  if (errB || !authB.user) throw errB ?? new Error('User B sign-in failed')
  const uidA = authA.user.id, uidB = authB.user.id
  assert.notEqual(uidA, uidB, 'User A and User B must be distinct accounts')

  // Sweep orphaned rm-e2e-* teams older than 24 hours from previous interrupted runs.
  const orphanCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  await admin.from('teams').delete().like('name', 'rm-e2e-%').lt('created_at', orphanCutoff)

  // Provision an isolated ephemeral team via service_role (deleted in finally).
  const { data: team, error: teamErr } = await admin.from('teams')
    .insert({ name: runId, issue_prefix: 'E2E', created_by: uidA }).select('id').single()
  if (teamErr) throw teamErr
  teamId = Number(team.id)
  await admin.from('team_members').insert([
    { team_id: teamId, user_id: uidA, role: 'owner' },
    { team_id: teamId, user_id: uidB, role: 'member' },
  ]).throwOnError()
  const { data: actors } = await admin.from('team_actors').insert([
    { team_id: teamId, kind: 'human', user_id: uidA, display_name: 'Owner-A', email: emailA, enabled: true },
    { team_id: teamId, kind: 'human', user_id: uidB, display_name: 'Member-B', email: emailB, enabled: true },
  ]).select('id,user_id').throwOnError()
  const actorA = Number(actors.find(a => a.user_id === uidA).id)
  const actorB = Number(actors.find(a => a.user_id === uidB).id)
  const { data: proj } = await admin.from('projects')
    .insert({ team_id: teamId, name: 'Repo-E2E', sort_order: 1 }).select('id').single().throwOnError()
  const projectId = Number(proj.id)

  const cmd = (client, p_cmd, p_expected = null, p_key = crypto.randomUUID()) =>
    rpc(client, 'workspace_command', { p_team_id: teamId, p_expected, p_key, p_cmd })
  const readWs = (client) => rpc(client, 'planning_workspace', { t: teamId })

  // 1. Seed version + requirement and verify Phase 1-C concurrent revision rejection.
  const vid = Number(await cmd(clientA, {
    kind: 'version',
    version: { id: 0, name: 'V1-Live', state: 'open', health: 'on_track', startDate: '', releaseDate: '', description: '' },
  }))
  const issueInput = {
    id: 0, versionId: vid, parentId: 0, title: '敏感需求标题-LIVE', category: 'business', direction: '',
    state: 'todo', priority: 'high', assignee: 'Member-B', assigneeActorId: actorB,
    productActorId: actorA, engineerId: actorB, labels: [], squadId: 0, workflowId: 0,
    background: '背景', implementation: '方案', scope: '国内订单', acceptance: '重试不超过3次', sourceUrl: '',
    projects: [{ projectId, group: 'backend', state: 'todo', branch: 'feat/init', baseBranch: 'main', pushTarget: '' }],
  }
  const rid = Number(await cmd(clientA, { kind: 'issue', input: issueInput }))

  let wsA = await readWs(clientA)
  let wsB = await readWs(clientB)
  const rev0 = wsB.requirements.find(r => r.id === rid).revision
  const vRev0 = wsA.versions.find(v => v.id === vid).revision

  await cmd(clientA, { kind: 'state', input: { id: rid, state: 'in_progress', revision: rev0 } })
  await assert.rejects(cmd(clientB, { kind: 'state', input: { id: rid, state: 'done', revision: rev0 } }), /需求修订冲突/)
  await assert.rejects(cmd(clientB, { kind: 'delivery', input: { id: rid, projectId, group: 'backend', branch: 'feat/stale', revision: rev0 } }), /需求修订冲突/)
  await assert.rejects(cmd(clientB, { kind: 'child', input: { parentId: rid, title: '过期子项', parentRevision: rev0 } }), /需求修订冲突/)
  await assert.rejects(cmd(clientB, { kind: 'deleteIssue', input: { id: rid, logs: 1, deliveries: 1, revision: rev0 } }), /需求修订冲突/)

  await cmd(clientA, { kind: 'pin', id: vid, pinned: true, revision: vRev0 })
  await assert.rejects(cmd(clientA, { kind: 'health', id: vid, health: 'at_risk', revision: vRev0 }), /版本修订冲突/)
  console.log('[1/5] Dual-account optimistic locking & revision conflict checks passed')

  // 2. Realtime comment delivery, idempotency, reply + @mention dedup, scoped inbox read.
  const commentEventsA = []
  const noticeEventsB = []
  const teamEventsB = []
  await subscribeTable(clientA, 'comments-a', 'requirement_comments', `team_id=eq.${teamId}`, e => commentEventsA.push(e))
  let chNoticeB = await subscribeTable(clientB, 'notice-b', 'discussion_notifications', `team_id=eq.${teamId}`, e => noticeEventsB.push(e))
  await subscribeTable(clientB, 'team-b', 'team_members', `team_id=eq.${teamId}`, e => teamEventsB.push(e))

  const c1 = { id: crypto.randomUUID(), body: '敏感讨论正文-首条', mentions: [] }
  await rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: c1 })
  await rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: c1 }) // idempotent retry
  await assert.rejects(rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: { ...c1, body: 'tampered' } }), /评论编号已使用/)
  await waitFor(() => commentEventsA.some(e => e.new?.id === c1.id), 'Realtime comment INSERT on A')

  const c2 = { id: crypto.randomUUID(), body: '回复并重复提及 @Member-B', replyTo: c1.id, mentions: [actorB, actorB, actorA] }
  await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: c2 })
  await waitFor(() => noticeEventsB.some(e => e.new?.comment_id === c2.id), 'Realtime notification INSERT on B')

  const inboxB1 = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: null })
  const inboxA1 = await rpc(clientA, 'discussion_inbox', { t: teamId, account: uidA, seen: null })
  assert.equal(inboxB1.filter(i => i.id === c2.id).length, 1, 'Reply + duplicate mention must dedupe to 1 notification')
  assert.equal(inboxA1.filter(i => i.id === c2.id).length, 0, 'Author must not notify self')
  const marked = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: [c2.id] })
  assert.ok(marked.find(i => i.id === c2.id)?.readAt)
  console.log('[2/5] Realtime comment delivery, idempotency, and mention dedup passed')

  // 3. Handoff snapshot signing + concurrent scope edit conflict.
  wsB = await readWs(clientB)
  const q = {
    id: crypto.randomUUID(), revision: 0, question: '重试上限？', impact: '国内订单',
    suggestion: '最多3次', required: true, sources: [{ requirementId: rid, commentId: c1.id }],
  }
  await cmd(clientB, { kind: 'handoff', action: 'submit', requirementId: rid, expectedRound: 0, summary: '核对上限', questions: [q] }, wsB.planning.revision)
  wsB = await readWs(clientB)
  const curReq = wsB.requirements.find(r => r.id === rid)
  await cmd(clientB, { kind: 'issue', input: { ...issueInput, id: rid, revision: curReq.revision, state: curReq.state, scope: '国内零售（不含跨境）' } })
  wsA = await readWs(clientA)
  await assert.rejects(
    cmd(clientA, { kind: 'handoff', action: 'confirm', requirementId: rid, expectedRound: 1, summary: '核对上限', questions: [{ ...q, revision: 1, answer: '3次' }] }, wsA.planning.revision),
    /已变更/,
  )
  await cmd(clientB, { kind: 'handoff', action: 'submit', requirementId: rid, expectedRound: 1, summary: '核对上限v2', questions: [{ ...q, revision: 1 }] }, wsA.planning.revision)
  wsA = await readWs(clientA)
  await cmd(clientA, { kind: 'handoff', action: 'confirm', requirementId: rid, expectedRound: 2, summary: '核对上限v2', questions: [{ ...q, revision: 2, answer: '3次' }] }, wsA.planning.revision)
  wsB = await readWs(clientB)
  await cmd(clientB, { kind: 'handoff', action: 'continue', requirementId: rid, expectedRound: 2, summary: '核对上限v2', questions: [{ ...q, revision: 2, answer: '3次' }] }, wsB.planning.revision)
  console.log('[3/5] Handoff signing and stale-snapshot rejection passed')

  // 4. Realtime disconnect & reconnect catch-up.
  await clientB.removeChannel(chNoticeB)
  const c3 = { id: crypto.randomUUID(), body: '断线期间消息1', mentions: [actorB] }
  const c4 = { id: crypto.randomUUID(), body: '断线期间消息2', mentions: [actorB] }
  await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: c3 })
  await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: c4 })
  chNoticeB = await subscribeTable(clientB, 'notice-b-reconnect', 'discussion_notifications', `team_id=eq.${teamId}`, () => {})
  const caughtUp = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: null })
  const unread = caughtUp.filter(i => !i.readAt)
  assert.deepEqual(unread.map(i => i.id).sort(), [c3.id, c4.id].sort(), 'Reconnect resync must catch up both missed notices')
  const afterOne = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: [c3.id] })
  assert.equal(afterOne.filter(i => !i.readAt).length, 1)
  console.log('[4/5] Realtime disconnect and reconnect catch-up passed')

  // 5. Member revocation (depart) -> immediate permission loss + RLS zero-row isolation + history preserved for A.
  wsA = await readWs(clientA)
  await cmd(clientA, {
    kind: 'depart', actorId: actorB, replacementId: actorA,
    date: new Date().toISOString().slice(0, 10), transferAssignments: false,
  }, wsA.planning.revision)
  await waitFor(() => teamEventsB.length > 0, 'Realtime team_members change on B')

  assert.equal(await readWs(clientB), null, 'Revoked member must receive null from planning_workspace')
  await assert.rejects(rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: null }), /无权访问/)
  await assert.rejects(rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: null }), /无权访问/)
  await assert.rejects(cmd(clientB, { kind: 'state', input: { id: rid, state: 'done', revision: 1 } }), /非团队成员/)

  for (const table of ['requirements', 'requirement_comments', 'discussion_notifications']) {
    const { data: leaked } = await clientB.from(table).select('*').eq('team_id', teamId)
    assert.deepEqual(leaked ?? [], [], `RLS leaked rows from ${table} after revocation`)
  }
  const historyForA = await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: null })
  assert.equal(historyForA.find(r => r.id === c1.id)?.authorId, actorB, 'Historical authorId must stay intact')
  console.log('[5/5] Member revocation, RLS zero-leak, and historical author preservation passed')
} finally {
  for (const { client, ch } of channels) await client.removeChannel(ch).catch(() => {})
  await clientA.auth.signOut().catch(() => {})
  await clientB.auth.signOut().catch(() => {})
  if (teamId > 0) {
    await admin.from('teams').delete().eq('id', teamId).like('name', 'rm-e2e-%')
    console.log(`Cleaned up ephemeral team ${teamId} (${runId})`)
  }
}
