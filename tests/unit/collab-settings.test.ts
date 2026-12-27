import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { allowsInvites, noticeKey, readNoticeSettings, saveInvites } from '@/lib/collab/settings'
import { groupNotices } from '@/lib/collab/settings-notices'
import { localRoom, roomView } from '@/lib/collab/room-model'
import { queueRows } from '@/lib/collab/queue-preferences'
import { claimConsult, consultKey, consultTargets, guestBots, guestPrompt, guestShare, readConsultQueue, type ConsultItem } from '@/lib/collab/guest-consult'
import { flowParticipant } from '@/lib/collab/consultation'
import { allowsGuestBots, saveGuestBots } from '@/lib/collab/settings'
import { configureNodes, nodeDefaults, nodeKey, nodeSettings, validateNode } from '@/lib/collab/node-settings'
import type { CollabSession } from '@/lib/collab/types'
import { consultSuggestion } from '@/lib/collab/consult-suggestion'
import { allowsSuggestions, saveSuggestions } from '@/lib/collab/settings'

let scope = 'team-a'
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => scope }))
beforeEach(() => {
  scope = 'team-a'
  vi.stubGlobal('window', {})
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

const session: CollabSession = {
  id: 'room', name: '讨论', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, creatorActorId: 1,
  status: 'failed', stageIndex: 0, revision: 2, updatedAt: '', docs: [], comments: [], assets: [],
  stages: [{ slot: 'coder', title: '编码', actorId: 2, approverId: 3 }],
  messages: [{ type: 'failed', id: 'run', actorId: 2, text: '失败', createdAt: '2026-12-26T08:10:00Z' }],
}
const actors = [
  { id: 1, displayName: '产品', teamId: 1, enabled: true, kind: 'human' as const },
  { id: 2, displayName: '研发', teamId: 1, enabled: true, kind: 'bot' as const },
  { id: 3, displayName: '审批', teamId: 1, enabled: true, kind: 'human' as const },
]

it('只在本人启用的编排流提取单条正式提问，过滤咨询回复、其他团队、临时 Bot 与重名', () => {
  const target = { ...actors[1], id: 4, displayName: '测试' }
  const others = [...actors, target, { ...target, id: 5, displayName: '临时专家' }]
  const source = { ...session.messages[0], type: 'summary' as const, stageIndex: 0,
    nodeOutput: { name: '方案', body: '核对边界\n@测试 是否覆盖退款？', inputs: [], findings: [], decisions: [] } }
  const flow = { ...session, stages: [...session.stages, { actorId: 4, title: '测试', slot: 'tester' }], messages: [source] }
  const read = (message = source, roster = others) => consultSuggestion(flow, message, roster, 1)
  expect(read()).toBeUndefined()
  expect(saveSuggestions(1, 1, true)).toBe(true)
  expect(read()).toEqual({ actorId: 4, question: '是否覆盖退款？', referenceId: 'run', suggested: true })
  expect(allowsSuggestions(1, 3)).toBe(false)
  expect(allowsSuggestions(2, 1)).toBe(false)
  expect(read({ ...source, consultationId: 'ask' })).toBeUndefined()
  expect(read({ ...source, commentIndex: 0 })).toBeUndefined()
  expect(read(source, [...others, { ...target, id: 6 }])).toBeUndefined()
  for (const body of ['@临时专家 核对？', '@研发 核对？', '@产品 核对？', '@测试 核对', '@测试 @研发 确认？', '@测试 一？\n@测试 二？']) {
    expect(read({ ...source, nodeOutput: { ...source.nodeOutput, body } })).toBeUndefined()
  }
  scope = 'team-b'
  expect(read()).toBeUndefined()
  scope = 'team-a'
  saveSuggestions(1, 1, false)
  expect(read()).toBeUndefined()
})

it('按账号、团队和编排流隔离设置，读取失败时使用默认值', () => {
  expect(allowsInvites(1)).toBe(true)
  expect(saveInvites(1, false)).toBe(true)
  expect(allowsInvites(1)).toBe(false)
  expect(allowsInvites(2)).toBe(true)
  localStorage.setItem(noticeKey(1), JSON.stringify({ mode: 'tasks', failed: false }))
  expect(readNoticeSettings(noticeKey(1))).toEqual({ mode: 'tasks', failed: false, completed: true })
  const defaults = { mode: 'mentions', failed: true, completed: true }
  expect(readNoticeSettings(noticeKey(3))).toEqual(defaults)
  scope = 'team-b'
  expect(allowsInvites(1)).toBe(true)
  expect(readNoticeSettings(noticeKey(1))).toEqual(defaults)
  localStorage.setItem(noticeKey(1), 'broken')
  expect(readNoticeSettings(noticeKey(1))).toEqual(defaults)
})

it('消息范围、静音、执行提醒和已读位置独立生效', () => {
  const initial = localRoom(session, actors, 3)
  const base = { id: 'message', kind: 'message' as const, seq: 1, actorId: 1, text: '你好', mentions: [],
    createdAt: '2026-12-26T16:05:00+08:00', received: true }
  initial.messages = [base, { ...base, seq: 2, id: 'reply', replyActorId: 3, createdAt: '2026-12-26T08:12:00Z' }]
  const room = roomView(initial, 3)
  const settings = readNoticeSettings(noticeKey(3))
  const list = (changes = {}, seen = {}) => groupNotices([session], { room }, { ...settings, ...changes }, seen).map(n => n.id)
  expect(list()).toEqual(['reply', 'run'])
  expect(list({ mode: 'all' })).toEqual(['reply', 'run', 'message'])
  expect(list({ mode: 'tasks' })).toEqual([])
  expect(list({ failed: false })).toEqual(['reply'])
  expect(list({}, { room: 'run' })).toEqual(['reply'])
  const reviewed = { ...session, messages: [...session.messages, {
    id: 'consult', actorId: 1, type: 'human' as const, text: '追加咨询', consultationId: 'consult', createdAt: '',
  }] }
  expect(groupNotices([reviewed], { room }, settings, { room: 'run' }).map(n => n.id)).toEqual(['reply'])
  room.preference.muted = true
  expect(list({ mode: 'all' })).toEqual([])
  expect(room.unread).toBe(2)
  const view = { sessions: [session], actors, myActorId: 3 }
  expect(queueRows(view, {}, 'mentions', '', { room }, true)).toEqual([])
  room.messages[0].mentions = [3]
  expect(queueRows(view, {}, 'mentions', '', { room }, true)).toEqual([session])
  room.readThrough = 1
  expect(queueRows(view, {}, 'mentions', '', { room }, true)).toEqual([])
})

it('我参与保留审批人和发起人，团队包含其他群', () => {
  const other = { ...session, id: 'other', creatorActorId: 4, stages: [] }
  const view = { sessions: [session, other], myActorId: 3, actors }
  const rooms = { room: roomView(localRoom(session, actors, 3), 3), other: roomView(localRoom(other, actors, 3), 3) }
  expect(queueRows(view, {}, 'active', '', rooms, true)).toEqual([session])
  expect(queueRows(view, {}, 'active', '', rooms)).toEqual([session, other])
  expect(queueRows(view, {}, 'active', '审批', rooms)).toEqual([session])
})

it('临时 Bot 只允许本团队群外的启用直连专家，群内临时成员没有正式操作权限', () => {
  const bot = { ...actors[1], id: 9, botEngine: 'custom' as const }
  const others = [bot, { ...bot, id: 11, teamId: 2 }, { ...bot, id: 12, enabled: false }, { ...actors[1], id: 13 }]
  const room = roomView(localRoom(session, actors, 3), 3)
  expect(guestBots(session, [...actors, ...others], 3, room)).toEqual([bot])
  expect(guestBots(session, [...actors, ...others], 3, { ...room, readOnly: true })).toEqual([])
  expect(guestBots(session, [...actors, ...others], 3, { ...room, isMember: false })).toEqual([])
  expect(flowParticipant(session, 5)).toBe(false)
  expect(flowParticipant({ ...session, creatorActorId: undefined }, 5, [5])).toBe(false)
  expect(flowParticipant({ ...session, creatorActorId: undefined }, 5)).toBe(true)
  expect(flowParticipant(session, 3)).toBe(true)
  expect(allowsGuestBots(1)).toBe(true)
  expect(saveGuestBots(1, false)).toBe(true)
  expect(allowsGuestBots(1)).toBe(false)
  expect(allowsGuestBots(2)).toBe(true)
})

it('等待他人确认时只可引用咨询临时 Bot，确认人可咨询节点 Bot', () => {
  const waiting: CollabSession = { ...session, status: 'blocked', gate: {
    id: 'question', kind: 'question', ownerActorId: 3, reason: '待审批',
  } }
  const room = roomView(localRoom(waiting, actors, 1), 1)
  const view = { session: waiting, actors, myActorId: 1, room, consult: vi.fn() }
  expect(consultTargets(view, true).bots).toEqual([])
  const guest = { ...actors[1], id: 9, botEngine: 'custom' as const }
  const withGuest = { ...view, actors: [...actors, guest] }
  expect(consultTargets(withGuest, true).bots).toEqual([guest])
  const owner = { ...withGuest, myActorId: 3 }
  expect(consultTargets(owner, true).bots).toEqual([actors[1], guest])
  expect(consultTargets(owner, true).guests).toEqual([guest])
  expect(consultTargets({ ...owner, readOnly: true }, true).nodes).toEqual([])
  expect(consultTargets({ ...owner, consult: undefined }, true).nodes).toEqual([])
  expect(consultTargets({ ...owner, session: { ...waiting, status: 'completed' } }, true).nodes).toEqual([])
  expect(consultTargets({ ...owner, room: { ...room, readOnly: true } }, true).bots).toEqual([])
  expect(consultTargets({ ...owner, room: { ...room, isMember: false } }, true).bots).toEqual([])
  expect(consultTargets(owner, false).bots).toEqual([])
})

it('受邀成员只能咨询临时 Bot，已在群内的 Bot 须为受邀访客', () => {
  const guest = { ...actors[1], id: 9, botEngine: 'custom' as const }
  const member = { ...actors[0], id: 8 }
  const room = roomView(localRoom(session, actors, 1), 1)
  const invited = { ...room, memberIds: [...room.memberIds, guest.id, member.id], invitedIds: [member.id, guest.id] }
  const view = { session, actors: [...actors, guest, member], myActorId: member.id, room: invited, consult: vi.fn() }
  expect(consultTargets(view, true).bots).toEqual([guest])
  expect(consultTargets({ ...view, room: { ...invited, invitedIds: [member.id] } }, true).bots).toEqual([])
})

it('排队不执行，手动领取后不能重复发送，分享保留来源且不泄露提问和引用', () => {
  const key = consultKey('team-a', 3, 'room')
  const item: ConsultItem = {
    id: 'ask', actorId: 9, guest: true, name: '专家', question: '核对', quote: '原消息', state: 'queued',
  }
  claimConsult(key, item, true, true)
  expect(readConsultQueue(key)).toEqual([item])
  expect(readConsultQueue(consultKey('team-a', 1, 'room'))).toEqual([])
  expect(claimConsult(key, item, false).rows[0].state).toBe('running')
  expect(() => claimConsult(key, item, false)).toThrow()
  expect(guestPrompt(actors[1], item)).toContain('原消息')
  expect(() => guestShare(item)).toThrow()
  expect(guestShare({ ...item, state: 'answered', reply: '建议确认' })).toBe('【临时 Bot 咨询 · 专家】\n建议确认')
})

it('按节点保存新群配置，保留旧群快照，需求评审始终强制开启', () => {
  const stages = [{ id: 'a', actorId: 2, slot: 'clarifier', title: '主持' },
    { id: 'b', actorId: 4, slot: 'spec_reviewer', title: '评审', inputs: ['a'] }]
  const roster = [...actors, { ...actors[1], id: 4 }]
  const original = configureNodes(stages, roster, scope, 1)
  const key = nodeKey(scope, 1, 'b')
  localStorage.setItem(key, JSON.stringify(validateNode({ ...nodeDefaults('spec_reviewer'), review: false,
    questions: false, outputName: ' 评审意见 ', requirements: '逐条引用' })))
  const next = configureNodes(stages, roster, scope, 1)
  expect(next[1].nodePolicy).toEqual({ questions: false, review: true, outputName: '评审意见', requirements: '逐条引用' })
  expect(original[1].nodePolicy).toEqual(nodeDefaults('spec_reviewer'))
  expect(nodeSettings(nodeKey(scope, 2, 'b'), 'spec_reviewer')).toEqual(nodeDefaults('spec_reviewer'))
  expect(nodeSettings(nodeKey('team-b', 1, 'b'), 'spec_reviewer')).toEqual(nodeDefaults('spec_reviewer'))
  expect(() => validateNode({ ...nodeDefaults('clarifier'), outputName: '多行\n名称' })).toThrow()
})
