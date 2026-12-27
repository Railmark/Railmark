import { guestShare, type ConsultItem } from './guest-consult'
import { maxRoomMessageLength, type Room } from './room-model'

type Outbox = readonly { sessionId: string, action: { data: { id: string } }, error?: string }[]
type Delivery = 'shared' | 'pending' | 'failed' | 'available'

export function consultDelivery(item: ConsultItem, sessionId: string, room: Room | undefined, outbox: Outbox = []): Delivery {
  // The room may acknowledge a send before the outbox retires its retry record.
  if (room?.messages.some(m => m.kind === 'message' && m.id === item.id && !m.received)) return 'shared'
  const queued = outbox.find(row => row.sessionId === sessionId && row.action.data.id === item.id)
  if (queued) return queued.error ? 'failed' : 'pending'
  // Legacy 'shared' meant queued. Both room sources return full history, and
  // read/preference changes can advance seq without adding a message.
  return room ? 'available' : 'pending'
}

export function consultShareText(item: ConsultItem | undefined, sessionId: string, room: Room | undefined, outbox: Outbox = []) {
  if (!room) throw Error('群聊正在同步')
  if (!room.isMember) throw Error('仅群成员可发言')
  if (room.readOnly) throw Error('当前需求已只读')
  if (!item?.id || !sessionId || consultDelivery(item, sessionId, room, outbox) !== 'available')
    throw Error('咨询已更新，请核对最新消息')
  if (item.invited && !room.invitedIds.includes(item.actorId)) throw Error('咨询对象已变更，请重新选择')
  if (typeof item.reply !== 'string' || !item.reply.trim()) throw Error('当前咨询结果不可分享')
  const text = guestShare(item.state === 'shared' ? { ...item, state: 'answered' } : item)
  if (text.trim().length > maxRoomMessageLength) throw Error('请输入 1 至 8000 字的消息')
  return text
}
