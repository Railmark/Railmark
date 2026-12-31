import { describe, expect, it } from 'vitest'
import { buildWorkModel } from '@/components/workspace/team/my-work-model'
import type { Team, TeamActor } from '@/lib/cloud/types'
import type { Room, RoomMessage } from '@/lib/collab/room-model'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'
import { buildInbox, deriveReviewEvents, filterInbox, inboxCounts, type InboxInput } from '@/lib/inbox/model'
import { inboxMember } from '@/lib/inbox/model-pending'
import { gateAssignmentId } from '@/lib/inbox/model-review'
import type { ReviewEvent } from '@/lib/inbox/types'
import type { Workspace } from '@/lib/mygo'
import { encodeHandoffSource } from '@/lib/planning/handoff'
import type { Handoff } from '@/lib/planning/types'

const at = '2026-12-26T23:00:00.000Z'
const actors: TeamActor[] = [1, 2, 3].map(id => ({
  id, teamId: 1, userId: 'u' + id, displayName: '同名', kind: 'human', enabled: true,
}))
const message: CollabMessage = { id: '42', actorId: 2, stageIndex: 0, type: 'question', text: '审核产物', createdAt: at }
const session: CollabSession = {
  id: 's', requirementId: 1, requirementKey: 'RM-1', name: '发布', workflowId: 2,
  creatorActorId: 2, stages: [{ id: 'node', actorId: 2, title: '交付', slot: 'coder', approverId: 1 }],
  stageIndex: 0, status: 'blocked', gate: { id: message.id, kind: 'question', approval: true, ownerActorId: 1, reason: message.text },
  messages: [message], updatedAt: at, revision: 1, docs: [], assets: [], comments: [],
}
const req = {
  id: 1, key: 'RM-1', title: '需求', implementation: '', scope: '', acceptance: '', versionId: 1,
  state: 'in_review', engineerId: 1, assigneeActorId: 1,
}
const round: Handoff = {
  requirementId: 1, revision: 1, actorId: 2, actorName: '研发', productActorId: 1, engineerId: 2,
  snapshot: encodeHandoffSource({ ...req, children: [] }), status: 'product', action: 'submit', summary: '请核对',
  reason: '', createdAt: at, questions: [], local: false,
}
const comment = {
  id: message.id, requirementId: 1, authorId: 2, authorName: '小林', mentioned: true, repliedToMe: true,
  excerpt: '讨论', createdAt: at,
}
function inputs(...handoffs: Handoff[]): InboxInput {
  const data = { requirements: [{ ...req }], versions: [{ id: 1, state: 'open' }], planning: { handoffs } } as Workspace
  return {
    actorId: 1, actors, cloud: true, sessions: [session], data, rooms: {}, comments: [],
    settings: { mode: 'mentions', completed: true, failed: true }, seen: {}, readIds: new Set(), history: [],
  }
}

describe('I1、I3 共用处理资格', () => {
  it('禁用与未绑定的账号不会接手同名人的待办，仍可用账号收自己的评论', () => {
    const scope = { activeTeamId: 1, teams: [{ id: 1, source: 'cloud' } as Team],
      user: { id: 'u1', name: '同名', email: '' }, actors }
    expect(inboxMember(scope)).toBe(actors[0])
    expect(inboxMember({ ...scope, user: null })).toBeUndefined()
    expect(inboxMember({ ...scope, activeTeamId: 2 })).toBeUndefined()
    for (const me of [{ ...actors[0], enabled: false }, { ...actors[0], userId: undefined }]) {
      const roster = [me, ...actors.slice(1)]
      expect(inboxMember({ ...scope, actors: roster })).toBeUndefined()
      const rows = buildInbox({ ...inputs(round), actors: roster, comments: [comment] })
      expect(rows.map(item => item.id)).toEqual(['comment:42'])
    }
    const owner = { ...actors[0], enabled: false, userId: 'local-owner' }
    expect(inboxMember({ ...scope, teams: [{ id: 1, source: 'local' } as Team],
      actors: [owner, actors[1]] })).toBeUndefined()
  })

  it('待评审、普通经办、只读或无权群、冻结和取消不会产生额外审批', () => {
    const state = inputs(round)
    const count = (expected: number) => {
      expect(buildWorkModel({ ...state, myActor: actors[0] }).counts.pending).toBe(expected)
      expect(inboxCounts(buildInbox(state)).pending).toBe(expected)
    }
    state.sessions = []
    count(1)
    state.sessions = [session, session]
    count(2)
    state.rooms = { s: { isMember: false } as Room }
    count(1)
    state.rooms = { s: { isMember: true, readOnly: true, preference: { muted: true } } as Room }
    count(1)
    state.rooms = {}
    state.data.versions[0].state = 'released'
    count(0)
    state.data.versions[0].state = 'open'
    count(2)
    state.data.requirements[0].state = 'canceled'
    count(0)
  })

  it('冻结后原样重开恢复原已读，答复草稿不改变指派身份', () => {
    const state = inputs(round)
    state.sessions = []
    const event = deriveReviewEvents(state)[0]
    state.history = [{ ...event, readAt: at }]
    state.data.planning!.handoffs.push({ ...round, action: 'draft', createdAt: '2026-12-27T08:00:00Z' })
    state.data.versions[0].state = 'released'
    expect(buildInbox(state)).toMatchObject([{ status: '已冻结', pending: false }])
    state.data.versions[0].state = 'open'
    expect(buildInbox(state)).toMatchObject([{ id: event.id, pending: true, unread: false, target: { eventAt: at } }])
  })

  it('同卡转交再转回得到新身份，临时征询后恢复原身份', () => {
    const state = inputs()
    const origin = deriveReviewEvents(state)[0]
    const assign = (from: number, targetId: number, id: string): CollabMessage => ({
      ...message, actorId: from, type: 'human', id, intervention: {
        kind: 'assign', field: 'approverId', from, targetId, revision: 1, requirementRevision: 1,
      },
    })
    const messages = [message, assign(1, 3, 'a'), assign(3, 1, 'b')]
    state.history = [{ ...origin, readAt: at, outcome: 'transferred' }]
    state.sessions = [{ ...session, messages }]
    expect(gateAssignmentId(state.sessions[0])).toBe('b')
    const current = deriveReviewEvents(state)[0]
    expect(current.id).toBe('gate:s:42:b')
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 2, unread: 1, pending: 1 })
    state.history.push({ ...current, readAt: at })
    const request: CollabMessage = { ...message, id: 'x', intervention: { kind: 'request',
      roomId: 's', authorId: 3, seq: 1, revision: 2, requirementRevision: 1, targetId: 3,
      quotedText: '', previousGate: session.gate } }
    state.sessions = [{ ...session, messages: [...messages, request], gate: { ...session.gate!, id: 'x', ownerActorId: 3 } }]
    expect(inboxCounts(buildInbox(state)).pending).toBe(0)
    state.sessions = [{ ...session, messages: [...messages, request] }]
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 2, unread: 0, pending: 1 })
  })

  it('退回、重提、确认和继续仅产生一个当前交接，旧版不会因重提复活', () => {
    const state = inputs(round)
    state.sessions = []
    const product = deriveReviewEvents(state)[0]
    state.history.push(product)
    const add = (next: Partial<Handoff>) => state.data.planning!.handoffs.push({ ...round, ...next })
    add({ status: 'returned', action: 'return', reason: '补充依据', actorId: 1 })
    expect(buildInbox(state)).toMatchObject([{ unread: false, pending: false, status: '已退回' }])
    const engineer = buildInbox({ ...state, actorId: 2, history: [] })
    expect(engineer).toMatchObject([{ id: 'handoff:1:1:returned:2', pending: true, desktop: 'tasks', excerpt: '补充依据' }])
    add({ revision: 2 })
    expect(filterInbox(buildInbox(state), 'pending', 'review')).toMatchObject([{ target: { revision: 2 } }])
    add({ revision: 2, action: 'confirm', status: 'confirmed', actorId: 1 })
    const confirmed = deriveReviewEvents({ ...state, actorId: 2 })[0]
    expect(confirmed.id).toEqual('handoff:1:2:confirmed:2')
    add({ revision: 2, action: 'continue', status: 'continued' })
    expect(buildInbox({ ...state, actorId: 2, history: [confirmed] })).toMatchObject([{ pending: false, unread: false }])
  })

  it('依据变化只指派研发，失效成员不接收提醒', () => {
    const state = { ...inputs(round), sessions: [], actorId: 2 }
    state.data.requirements[0].title = '范围变更'
    expect(buildInbox(state)).toMatchObject([{ id: 'handoff:1:1:stale:1', pending: true }])
    expect(buildInbox({ ...state, actorId: 1 })).toHaveLength(0)
    expect(buildInbox({ ...state, actors: [{ ...actors[0], enabled: false }, actors[1]] })).toHaveLength(0)
  })
})

describe('I2、I4 消息与阅读', () => {
  it('同时间不同来源排序稳定，分页刷新保持顺序，回复他人的提及只有提及标签', () => {
    const state = inputs()
    state.comments = [
      { ...comment, id: 'b', repliedToMe: false }, { ...comment, id: 'a', mentioned: false },
      { ...comment, id: 'c', createdAt: '2026-12-27T00:00:01Z' },
    ]
    const rows = buildInbox(state)
    expect(rows.map(row => row.id)).toEqual(['comment:c', 'comment:a', 'comment:b', 'gate:s:42:42'])
    expect(rows[1].action).toBe('回复了你')
    expect(rows[2].action).toBe('提到了你')
    state.comments.reverse()
    expect(buildInbox(state)).toEqual(rows)
  })

  it('乱序协作快照保留最近修订，失去来源访问权后移除旧记录', () => {
    const state = inputs()
    const origin = deriveReviewEvents(state)[0]
    state.history = [{ ...origin, outcome: 'transferred' }]
    expect(buildInbox(state)).toMatchObject([{ pending: false, status: '已转交', desktop: undefined }])
    state.sessions = [{ ...session, revision: 2, gate: { ...session.gate!, ownerActorId: 2 } }, session]
    expect(buildInbox(state)).toMatchObject([{ pending: false, status: '已转交' }])
    state.data.requirements = []
    expect(buildInbox(state)).toEqual([])
  })

  it('Bot 产物的明确审批只告知有权的发起人，自动回退和普通消息不能构造决定', () => {
    const state = { ...inputs(), cloud: false, actorId: 3, actors: actors.map(a => a.id === 2 ? { ...a, kind: 'bot' as const } : a) }
    const decision: CollabMessage = { ...message, type: 'human', actorId: 1, id: 'approved', approvedNodeId: 'node' }
    const confirmed: CollabSession = { ...session, creatorActorId: 3, gate: undefined, status: 'completed', messages: [
      message, { ...decision, id: 'plain', approvedNodeId: undefined, text: '同意' },
      { ...decision, id: 'back', approvedNodeId: undefined, returnTo: 0 }, decision,
    ] }
    state.sessions = [confirmed]
    expect(buildInbox(state)).toMatchObject([{ id: 'result:s:approved', pending: false, desktop: 'results' }])
    expect(buildInbox({ ...state, actorId: 1 })).toEqual([])
    expect(buildInbox({ ...state, sessions: [{ ...confirmed, creatorActorId: undefined }] })).toEqual([])
  })

  it('两条未读、两项待处理，重复同步去重且已读不影响待处理和排序', () => {
    const state = inputs(round)
    state.comments = [comment, comment]
    state.readIds = new Set(['handoff:1:1:product:1'])
    const rows = buildInbox(state)
    expect(inboxCounts(rows)).toEqual({ all: 3, unread: 2, pending: 2 })
    expect(filterInbox(rows, 'unread', 'mentions')).toMatchObject([{ action: '回复并提及了你' }])
    expect(filterInbox(rows, 'unread', 'review')).toMatchObject([{ id: 'gate:s:42:42' }])
    state.readIds = new Set(rows.map(item => item.id))
    state.comments = [{ ...comment, readAt: at }]
    const after = buildInbox(state)
    expect(after.map(item => item.id)).toEqual(rows.map(item => item.id))
    expect(inboxCounts(after)).toEqual({ all: 3, unread: 0, pending: 2 })
  })

  it('群游标、单项回执、群通知范围、邀请、静音和正式待办互不覆盖', () => {
    const state = inputs()
    const reply: RoomMessage = { id: '42', actorId: 2, createdAt: at, seq: 1, mentions: [1], replyActorId: 1,
      received: true, kind: 'message', text: '回复并提及' }
    const room = { isMember: true, preference: { muted: false }, readThrough: 0, invitedIds: [], messages: [
      reply, { ...reply, id: 'invite', seq: 2, kind: 'invite' }, { ...reply, id: 'plain', seq: 3, mentions: [], replyActorId: 3 },
      { ...reply, id: 'mine', actorId: 1, seq: 4, received: false },
    ] } as unknown as Room
    state.rooms = { s: room }
    state.comments = [comment]
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 4, unread: 4, pending: 1 })
    expect(filterInbox(buildInbox(state), 'unread', 'other')).toMatchObject([{ id: 'group:s:invite', desktop: undefined }])
    state.settings.mode = 'all'
    state.readIds = new Set(['group:s:invite'])
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 5, unread: 4, pending: 1 })
    expect(room.readThrough).toBe(0)
    room.readThrough = 2
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 5, unread: 3, pending: 1 })
    room.preference.muted = true
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 2, unread: 2, pending: 1 })
    room.preference.muted = false
    state.settings.mode = 'tasks'
    expect(inboxCounts(buildInbox(state))).toEqual({ all: 2, unread: 2, pending: 1 })
  })

  it('结构化审核结果具备原决定出处，同时关闭执行提醒时不会消除正式结果', () => {
    const decision: CollabMessage = { ...message, id: 'approved', type: 'human', actorId: 1, approvedNodeId: 'node' }
    const state = { ...inputs(), actorId: 2, sessions: [{ ...session, status: 'completed' as const, gate: undefined,
      messages: [message, decision] }] }
    const result: ReviewEvent = { id: 'result:s:approved', kind: 'result', sessionId: 's', requirementId: 1,
      status: 'approved', actorId: 1, createdAt: at, messageId: 'approved' }
    state.history = [result]
    state.rooms = { s: { isMember: true, preference: {}, messages: [], invitedIds: [] } as unknown as Room }
    expect(buildInbox(state)).toMatchObject([{ id: result.id, action: '审核通过', pending: false, desktop: 'results' }])
    state.settings.completed = false
    expect(buildInbox(state)).toHaveLength(1)
    state.rooms.s.isMember = false
    expect(buildInbox(state)).toHaveLength(0)
  })
})
