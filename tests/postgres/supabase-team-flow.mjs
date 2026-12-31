import { cleanTeam } from './supabase-team-cleanup.mjs'
import assert from 'node:assert/strict'
import { verifyRoom } from './supabase-team-room.mjs'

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

const rpc = async (client, fn, params) => {
  const { data, error } = await client.rpc(fn, params)
  if (error) throw Object.assign(new Error(error.message), { code: error.code })
  return data
}

// Operate only on teams created by this run. All business operations use signed-in clients.
export async function verifyTeamFlow({ admin, clientA, clientB, emailA, passA, emailB, passB }) {
  const runId = 'rm-e2e-' + crypto.randomUUID()
  const teams = new Map()
  const channels = []
  function subscribeTable(client, name, table, filter, onEvent, event = '*') {
    const { promise, resolve, reject } = Promise.withResolvers()
    const ch = client.channel(`${runId}-${name}`)
      .on('postgres_changes', { event, schema: 'public', table, ...(filter && {filter}) }, onEvent)
      .subscribe((status, err) => {
        if (status === 'SUBSCRIBED') resolve(ch)
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(err ?? new Error(`${name}: ${status}`))
      })
    channels.push({ client, ch })
    return promise
  }

  const create = async (client, suffix) => {
    const name = runId + suffix
    const id = await rpc(client, 'create_team_with_owner', { p_name: name, p_prefix: 'E2E', p_owner_name: 'QA 同名' })
    teams.set(id, {name,client})
    return id
  }
  try {
    const { data: authA, error: errA } = await clientA.auth.signInWithPassword({ email: emailA, password: passA })
    if (errA || !authA.user) throw errA ?? new Error('User A sign-in failed')
    const { data: authB, error: errB } = await clientB.auth.signInWithPassword({ email: emailB, password: passB })
    if (errB || !authB.user) throw errB ?? new Error('User B sign-in failed')
    const uidA = authA.user.id, uidB = authB.user.id
    assert.notEqual(uidA, uidB, 'User A and User B must be distinct accounts')

    const teamId = await create(clientA, '-a')
    const second = await create(clientB, '-b')
    const cmd = (client, p_cmd, p_expected = null, p_key = crypto.randomUUID(), p_team_id = teamId) =>
      rpc(client, 'workspace_command', { p_team_id, p_expected, p_key, p_cmd })
    const readWs = (client, t = teamId) => rpc(client, 'planning_workspace', { t })
    assert.equal(await readWs(clientB), null)
    const actorB = await cmd(clientA, { kind: 'placeholder', displayName: 'QA 同名', email: '', targetSquadIds: [] })
    const token = crypto.randomUUID()
    await clientA.from('team_invites').insert({ team_id: teamId, token, target_actor_id: actorB }).throwOnError()
    assert.equal(await rpc(clientB, 'accept_team_invite', { p_token: token, p_display_name: 'QA 同名' }), teamId)
    const { data: actors } = await clientB.from('team_actors').select('id,user_id,display_name,kind').eq('team_id',teamId).throwOnError()
    const actorA = actors.find(a => a.user_id === uidA).id
    assert.equal(actors.find(a => a.user_id === uidB).id, actorB)
    assert.notEqual(actorA,actorB)
    assert.equal(actors.filter(a => a.display_name === 'QA 同名').length, 2)
    const { data: proj } = await clientA.from('projects').insert({ team_id: teamId, name: 'Repo-E2E', sort_order: 1 }).select('id').single().throwOnError()
    const projectId = proj.id

    // 1. Seed version + requirement and verify Phase 1-C concurrent revision rejection.
    const vid = Number(await cmd(clientA, {
      kind: 'version',
      version: { id: 0, name: 'V1-Live', state: 'open', health: 'on_track', startDate: '', releaseDate: '', description: '' },
    }))
    const issueInput = {
      id: 0, versionId: vid, parentId: 0, title: '敏感需求标题-LIVE', category: 'business', direction: 'QA',
      state: 'todo', priority: 'high', assignee: 'QA 同名', assigneeActorId: actorB,
      productActorId: actorA, engineerId: actorB, labels: [], squadId: 0, workflowId: 0,
      background: '背景', implementation: '方案', scope: '国内订单', acceptance: '重试不超过3次', sourceUrl: '',
      projects: [{ projectId, group: 'backend', state: 'todo', branch: 'feat/init', baseBranch: 'main', pushTarget: '' }],
    }
    const rid = Number(await cmd(clientA, { kind: 'issue', input: issueInput }))

    let wsA = await readWs(clientA)
    let wsB = await readWs(clientB)
    const other = await cmd(clientB, { kind: 'issue', input: { id: 0, versionId: 0, title: 'Other', direction: 'QA', background: 'Other' } }, null, crypto.randomUUID(), second)
    const otherWs = await readWs(clientB, second)
    assert.equal(otherWs.requirements[0].issue_key, wsB.requirements[0].issue_key)
    assert.equal(otherWs.requirements[0].id, other)
    assert.deepEqual((await readWs(clientB)).requirements.map(r => r.id), [rid])
    assert.equal(await readWs(clientA, second), null)
    console.log('Placeholder claim, same-name members and team switching with duplicate issue keys passed')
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
    const {data: member} = await clientB.from('team_members').select('id')
      .eq('team_id',teamId).eq('user_id',uidB).single().throwOnError()
    await subscribeTable(clientB, 'team-b', 'team_members', null, e => {
      if (Number(e.old.id) === member.id) teamEventsB.push(e)
    }, 'DELETE')

    const c1 = { id: crypto.randomUUID(), body: '敏感讨论正文-首条', mentions: [] }
    await rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: c1 })
    await rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: c1 }) // idempotent retry
    await assert.rejects(rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: { ...c1, body: 'tampered' } }), /评论编号已使用/)
    await waitFor(() => commentEventsA.some(e => e.new?.id === c1.id), 'Realtime comment INSERT on A')

    const c2 = { id: crypto.randomUUID(), body: '回复并重复提及 @QA 同名', replyTo: c1.id, mentions: [actorB, actorB, actorA] }
    await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: c2 })
    await waitFor(() => noticeEventsB.some(e => e.new?.comment_id === c2.id), 'Realtime notification INSERT on B')

    const inboxB1 = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: null })
    const inboxA1 = await rpc(clientA, 'discussion_inbox', { t: teamId, account: uidA, seen: null })
    assert.equal(inboxB1.filter(i => i.id === c2.id).length, 1, 'Reply + duplicate mention must dedupe to 1 notification')
    assert.ok(inboxB1.some(i => i.id === c2.id && i.mentioned && i.repliedToMe))
    assert.equal(inboxA1.filter(i => i.id === c2.id).length, 0, 'Author must not notify self')
    const marked = await rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: [c2.id] })
    assert.ok(marked.find(i => i.id === c2.id)?.readAt)
    const resolve = resolved => rpc(clientB, 'discussion', {t:teamId, account:uidB, r:rid, c:{id:c1.id,resolved}})
    assert.ok((await resolve(true)).find(item => item.id === c1.id).resolvedAt)
    assert.equal((await resolve(false)).find(item => item.id === c1.id).resolvedAt, null)
    console.log('[2/5] Realtime comment delivery, idempotency, and mention dedup passed')

    // 3. Handoff snapshot signing + concurrent scope edit conflict.
    const updates = []
    await subscribeTable(clientA, 'review-a', 'personal_inbox_updates', `team_id=eq.${teamId}`, e => updates.push(e))
    const reviews = (client, seen = null) => rpc(client, 'personal_inbox', {
      t: teamId, account: client === clientA ? uidA : uidB, seen,
    })
    wsB = await readWs(clientB)
    const q = {
      id: crypto.randomUUID(), revision: 0, question: '重试上限？', impact: '国内订单',
      suggestion: '最多3次', required: true, sources: [{ requirementId: rid, commentId: c1.id }],
    }
    await cmd(clientB, { kind: 'handoff', action: 'submit', requirementId: rid, expectedRound: 0, summary: '核对上限', questions: [q] }, wsB.planning.revision)
    await waitFor(() => updates.some(e => e.new?.account_id === uidA), 'Realtime personal review assignment')
    const firstReview = await reviews(clientA)
    assert.equal(firstReview.unread, 1)
    assert.equal(firstReview.events[0].status, 'product')
    assert.equal((await reviews(clientB)).total, 0)
    assert.equal((await reviews(clientA, [firstReview.events[0].id])).unread, 0)
    wsB = await readWs(clientB)
    assert.equal(wsB.planning.handoffs.at(-1).status, 'product', 'Marking a notification read cannot approve work')
    const curReq = wsB.requirements.find(r => r.id === rid)
    await cmd(clientB, { kind: 'issue', input: { ...issueInput, id: rid, revision: curReq.revision, state: curReq.state, scope: '国内零售（不含跨境）' } })
    wsA = await readWs(clientA)
    await assert.rejects(
      cmd(clientA, { kind: 'handoff', action: 'confirm', requirementId: rid, expectedRound: 1, summary: '核对上限', questions: [{ ...q, revision: 1, answer: '3次' }] }, wsA.planning.revision),
      /已变更/,
    )
    const decision = async (client,action,round,question,reason='') => {
      const ws = await readWs(client)
      await cmd(client, {kind:'handoff', action, requirementId:rid, expectedRound:round, reason,
        summary: '核对重试范围', questions: [question]}, ws.planning.revision)
      return (await readWs(client)).planning.handoffs.at(-1)
    }
    const revised = await decision(clientB,'submit',1,{...q, revision:1})
    assert.equal(revised.revision,2)
    assert.equal(revised.questions[0].revision,1)
    const returned = await decision(clientA,'return',2,revised.questions[0],'请说明每单上限')
    assert.equal(returned.status,'returned')
    const returns = (await reviews(clientB)).events.filter(row => row.revision === 2 && row.status === 'returned')
    assert.equal(returns.length, 1)
    assert.equal(returns[0].readAt, undefined)
    const submitted = await decision(clientB,'submit',2,{...returned.questions[0],question:'每单的重试上限？'})
    assert.equal(submitted.questions[0].revision,2)
    const signed = await decision(clientA,'confirm',3,{...submitted.questions[0],answer:'3次'})
    const continued = await decision(clientB,'continue',3,signed.questions[0])
    assert.equal(continued.status,'continued')
    const confirmed = (await reviews(clientB)).events.find(row => row.revision === 3 && row.status === 'confirmed')
    assert.ok(confirmed?.readAt)
    assert.equal(confirmed.outcome, 'completed')
    assert.equal(continued.questions[0].answerActorId,actorA)
    assert.deepEqual(continued.questions[0].sources,q.sources)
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

    await verifyRoom({clientA, clientB, rpc, actorA, actorB, teamId, rid, bot: actors.find(a => a.kind === 'bot').id,
      subscribeTable, waitFor })

    // 5. Member revocation (depart) -> immediate permission loss + RLS zero-row isolation + history preserved for A.
    wsA = await readWs(clientA)
    await cmd(clientA, {
      kind: 'depart', actorId: actorB, replacementId: actorA,
      date: new Date().toISOString().slice(0, 10), transferAssignments: false,
    }, wsA.planning.revision)
    const revoked = waitFor(() => teamEventsB.length > 0, 'Realtime team_members change on B').then(()=>true,()=>false)

    assert.equal(await readWs(clientB), null, 'Revoked member must receive null from planning_workspace')
    await assert.rejects(reviews(clientB), /无权访问/)
    await assert.rejects(rpc(clientB, 'discussion', { t: teamId, account: uidB, r: rid, c: null }), /无权访问/)
    await assert.rejects(rpc(clientB, 'discussion_inbox', { t: teamId, account: uidB, seen: null }), /无权访问/)
    await assert.rejects(cmd(clientB, { kind: 'state', input: { id: rid, state: 'done', revision: 1 } }), /非团队成员/)

    for (const table of ['requirements', 'requirement_comments', 'discussion_notifications', 'personal_inbox_updates']) {
      const { data: leaked } = await clientB.from(table).select('*').eq('team_id', teamId).throwOnError()
      assert.deepEqual(leaked, [], `RLS leaked rows from ${table} after revocation`)
    }
    const historyForA = await rpc(clientA, 'discussion', { t: teamId, account: uidA, r: rid, c: null })
    assert.equal(historyForA.find(r => r.id === c1.id)?.authorId, actorB, 'Historical authorId must stay intact')
    assert.ok(await revoked,'Missing realtime revocation on B')
    console.log('[5/5] Member revocation, RLS zero-leak, and historical author preservation passed')
  } catch (error) {
    console.error('Cloud check:',error.code,error.message)
    throw error
  } finally {
    for (const { client, ch } of channels) await client.removeChannel(ch).catch(() => {})
    try {
      const results = await Promise.allSettled([...teams].map(([id, {name,client}]) => cleanTeam(admin, id, name, client)))
      for (const result of results) if(result.status === 'rejected') throw result.reason
    } finally {
      await Promise.all([clientA,clientB].map(client => client.auth.signOut({scope: 'local'})))
      await Promise.all([clientA,clientB].map(client => client.realtime.disconnect()))
    }
  }
}
