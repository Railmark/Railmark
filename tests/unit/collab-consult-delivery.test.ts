import { expect, it } from 'vitest'
import { consultDelivery, consultShareText } from '@/lib/collab/consult-delivery'
import type { ConsultItem } from '@/lib/collab/guest-consult'
import { maxRoomMessageLength, type Room, type RoomMessage } from '@/lib/collab/room-model'

const item: ConsultItem = {
  id: 'ask', actorId: 2, name: '顾问', guest: true, invited: true,
  question: '退款范围？', reply: '请核对重试次数。', state: 'answered',
}
const room: Room = {
  memberIds: [1, 2], invitedIds: [2], isMember: true, canInvite: true, canManage: true, readOnly: false,
  version: 8, readThrough: 0, preference: {}, messages: [], unread: 0, notices: [],
}
const sessionId = 'refund'
const queued = { sessionId, action: { data: { id: item.id } } }
const rejected = { ...queued, error: '发送失败' }
const message: RoomMessage = {
  id: item.id, actorId: 1, seq: 8, kind: 'message', createdAt: '', mentions: [], received: false,
  text: '【临时 Bot 咨询 · 顾问】\n请核对重试次数。',
}

it('排队、被拒和撤销分别反映真实状态，待发时不能重复分享', () => {
  expect(consultDelivery(item, sessionId, room, [queued])).toBe('pending')
  expect(consultDelivery(item, sessionId, room, [rejected])).toBe('failed')
  expect(() => consultShareText(item, sessionId, room, [queued])).toThrow('咨询已更新')
  expect(() => consultShareText(item, sessionId, room, [rejected])).toThrow('咨询已更新')
  expect(consultDelivery(item, sessionId, room, [])).toBe('available')
  expect(consultShareText(item, sessionId, room, [])).toBe(message.text)
})

it('群消息回执优先于过时的本机待发和失败记录，已分享不允许再发', () => {
  const delivered = { ...room, messages: [message] }
  expect(consultDelivery(item, sessionId, delivered)).toBe('shared')
  expect(consultDelivery(item, sessionId, delivered, [queued])).toBe('shared')
  expect(consultDelivery(item, sessionId, delivered, [rejected])).toBe('shared')
  expect(() => consultShareText(item, sessionId, delivered)).toThrow('咨询已更新')
})

it('旧版 shared 无法证明送达，群聊载入后才允许恢复分享，不修改原记录', () => {
  const legacy = { ...item, state: 'shared' as const }
  expect(consultDelivery(legacy, sessionId, undefined)).toBe('pending')
  expect(() => consultShareText(legacy, sessionId, undefined)).toThrow('正在同步')
  expect(consultDelivery(legacy, sessionId, room, [queued])).toBe('pending')
  expect(consultDelivery(legacy, sessionId, room, [rejected])).toBe('failed')
  const other = { ...room, messages: [{ ...message, id: 'another' }] }
  expect(consultDelivery(legacy, sessionId, other)).toBe('available')
  expect(consultShareText(legacy, sessionId, other)).toBe(message.text)
  expect(legacy.state).toBe('shared')
  expect(consultDelivery(legacy, sessionId, { ...room, messages: [message] })).toBe('shared')
})

it('不同会话、不同编号、附件和他人消息不能替代自己的分享回执', () => {
  const elsewhere = [{ ...queued, sessionId: 'payment' }, { ...queued, action: { data: { id: 'other' } } }]
  expect(consultDelivery(item, sessionId, room, elsewhere)).toBe('available')
  expect(consultDelivery(item, sessionId, { ...room, messages: [{ ...message, kind: 'file' }] })).toBe('available')
  expect(consultDelivery(item, sessionId, { ...room, messages: [{ ...message, received: true }] })).toBe('available')
})

it('分享前复查席位、群状态、邀请和结果本身，消息长度包含标题', () => {
  expect(() => consultShareText(undefined, sessionId, room)).toThrow('咨询已更新')
  expect(() => consultShareText(item, sessionId, { ...room, isMember: false })).toThrow('仅群成员')
  expect(() => consultShareText(item, sessionId, { ...room, readOnly: true })).toThrow('已只读')
  expect(() => consultShareText(item, sessionId, { ...room, invitedIds: [] })).toThrow('咨询对象已变更')
  expect(() => consultShareText({ ...item, guest: false }, sessionId, room)).toThrow('不可分享')
  expect(() => consultShareText({ ...item, state: 'running' }, sessionId, room)).toThrow('不可分享')
  expect(() => consultShareText({ ...item, reply: '  ' }, sessionId, room)).toThrow('不可分享')
  const limit = maxRoomMessageLength - (message.text.length - item.reply!.length)
  expect(consultShareText({ ...item, reply: '字'.repeat(limit) }, sessionId, room)).toHaveLength(maxRoomMessageLength)
  expect(() => consultShareText({ ...item, reply: '字'.repeat(limit + 1) }, sessionId, room)).toThrow('8000')
})
