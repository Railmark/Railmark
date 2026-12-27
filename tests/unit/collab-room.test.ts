import { describe, expect, it } from 'vitest'
import { applyLocal, localRoom, messageAction, roomView } from '../../lib/collab/room-model'
import type { TeamActor } from '../../lib/cloud/types'
import type { CollabSession } from '../../lib/collab/types'

const actors: TeamActor[] = [
  { id: 1, teamId: 1, kind: 'human', enabled: true, displayName: '产品' },
  { id: 2, teamId: 1, kind: 'bot', enabled: true, displayName: '主持' },
  { id: 3, teamId: 1, kind: 'human', enabled: true, displayName: '小林' },
  { id: 4, teamId: 1, kind: 'human', enabled: true, displayName: '旁观者' },
]
const session: CollabSession = {
  id: 'room', name: '讨论', requirementId: 1, requirementKey: 'RM-1',
  creatorActorId: 1, workflowId: 1, status: 'blocked', stageIndex: 0, updatedAt: '',
  gate: { id: 'gate', kind: 'question', ownerActorId: 3, reason: '范围' },
  stages: [{ title: '澄清', actorId: 2, slot: 'clarifier', approverId: 3 }],
  messages: [{ id: 'gate', type: 'question', actorId: 2, text: '范围', createdAt: '' }],
  docs: [], comments: [], assets: [], revision: 4,
}

describe('群聊', () => {
  it('保留流程成员和审批人，独立追加对话并按编号去重', () => {
    const initial = localRoom(session, actors, 1)
    expect(initial.memberIds).toEqual([1, 2, 3])
    expect(initial.canInvite).toBe(false)
    const command = messageAction(roomView(initial, 1), actors, '@小林 @小林 @旁观者 @主持', 'gate')
    const record = applyLocal(session, initial, 1, command)
    expect(record.messages[0]).toMatchObject({ replyActorId: 2, mentions: [3], received: false })
    const saved = localRoom(session, actors, 1, record)
    expect(applyLocal(session, saved, 1, command)).toEqual(record)
    expect(session.messages).toHaveLength(1)
    expect(session.revision).toBe(4)
    expect(() => applyLocal(session, initial, 1, { action: 'invite', data: { actorId: 4 } })).toThrow()
    expect(() => applyLocal(session, initial, 1, messageAction(roomView(initial, 1), actors, '回复', 'other'))).toThrow()
  })

  it('只统计本人收到的未读消息，静音保留未读，已读位置单调更新', () => {
    const initial = localRoom(session, actors, 3)
    const base = { id: 'm', kind: 'message' as const, seq: 1, actorId: 1, text: '你好', createdAt: '', mentions: [], received: true }
    initial.messages = [base, { ...base, id: 'm2', seq: 2, mentions: [3], replyActorId: 3 },
      { ...base, id: 'm3', seq: 3, actorId: 3, received: false }]
    const room = roomView(initial, 3)
    expect(room.unread).toBe(2)
    expect(room.notices.map(item => item.id)).toEqual(['m2'])
    const muted = roomView({ ...initial, preference: { muted: true } }, 3)
    expect(muted.notices).toHaveLength(0)
    expect(muted.unread).toBe(2)
    const record = applyLocal(session, initial, 3, { action: 'read', data: { through: 2 } })
    const next = localRoom(session, actors, 3, record)
    expect(applyLocal(session, next, 3, { action: 'read', data: { through: 1 } }).readThrough).toBe(2)
    expect(roomView(next, 3).unread).toBe(0)
  })
})
