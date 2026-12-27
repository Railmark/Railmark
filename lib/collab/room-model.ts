import type { TeamActor } from '../cloud/types'
import { mentionedActors } from './recipients'
import type { CollabSession } from './types'
import type { Attachment } from './attachment'

export interface RoomMessage {
  id: string
  seq: number
  kind: 'message' | 'invite' | 'file'
  stageId?: string
  attachment?: Attachment
  actorId: number
  text: string
  createdAt: string
  mentions: number[]
  replyTo?: string
  replyActorId?: number
  received: boolean
}

export interface RoomPreference {
  pinnedAt?: number
  archived?: boolean
  muted?: boolean
  nickname?: string
  draft?: string
}

export interface Room {
  messages: RoomMessage[]
  memberIds: number[]
  invitedIds: number[]
  isMember: boolean
  canInvite: boolean
  canManage: boolean
  readOnly: boolean
  version: number
  readThrough: number
  preference: RoomPreference
  unread: number
  notices: RoomMessage[]
}

export type RoomRecord = Pick<Room, 'messages' | 'readThrough' | 'preference'> & { invitedIds?: number[] }
export type RoomSnapshot = Omit<Room, 'unread' | 'notices'>
export type RoomAction =
  | { action: 'file', data: { id: string, attachment: Attachment, content: string } }
  | { action: 'send', data: { id: string, text: string, mentions: number[], replyTo?: string } }
  | { action: 'invite' | 'remove', data: { actorId: number } }
  | { action: 'read', data: { through: number } }
  | { action: 'prefer', data: RoomPreference }

export function localRoom(session: CollabSession, actors: TeamActor[], me: number, record?: RoomRecord): RoomSnapshot {
  const ids = new Set([session.creatorActorId, session.gate?.ownerActorId])
  const request = session.messages.find(m => m.id === session.gate?.id)?.intervention
  if (request?.kind === 'request') ids.add(request.previousGate?.ownerActorId)
  for (const stage of session.stages) {
    ids.add(stage.actorId)
    ids.add(stage.approverId)
    for (const id of Object.values(stage.targetActors ?? {})) ids.add(id)
  }
  for (const message of session.messages) {
    if (!session.creatorActorId && message.type === 'human') ids.add(message.actorId)
  }
  if (!session.creatorActorId) {
    ids.add(me)
    for (const comment of session.comments) ids.add(comment.actorId)
  }
  const inviter = actors.find(a => a.id === me && a.enabled && a.kind === 'human')
  const candidates = actors.filter(a => a.enabled && a.teamId === inviter?.teamId && a.kind === 'bot' &&
    ['custom', 'grok'].includes(a.botEngine ?? '') && !ids.has(a.id))
  const invitedIds = candidates.filter(a => record?.invitedIds?.includes(a.id)).map(a => a.id)
  const memberIds = actors.filter(a => a.enabled && ids.has(a.id)).map(a => a.id).concat(invitedIds)
  const isMember = memberIds.includes(me)
  const role = actors.find(a => a.id === me)?.role
  return {
    memberIds, invitedIds, isMember, canInvite: false, readOnly: false, version: 0,
    canManage: session.creatorActorId === me || role === 'admin' || role === 'owner',
    messages: record?.messages ?? [], readThrough: record?.readThrough ?? 0, preference: record?.preference ?? {},
  }
}

export function roomView(snapshot: RoomSnapshot, me: number, draft?: string): Room {
  const unread = snapshot.isMember
    ? snapshot.messages.filter(m => m.received && m.seq > snapshot.readThrough)
    : []
  const notices = snapshot.preference.muted ? [] : unread.filter(m => m.mentions.includes(me) || m.replyActorId === me)
  return { ...snapshot, preference: { ...snapshot.preference, draft }, unread: unread.length, notices }
}

export const maxRoomMessageLength = 8000

export function messageAction(room: Room, actors: TeamActor[], text: string, replyTo?: string): RoomAction {
  if (room.readOnly) throw Error('当前需求已只读')
  if (!room.isMember) throw Error('仅群成员可发言')
  const body = text.trim()
  if (!body || body.length > maxRoomMessageLength) throw Error('请输入 1 至 8000 字的消息')
  const humans = actors.filter(a => a.kind === 'human' && room.memberIds.includes(a.id))
  const mentions = mentionedActors(body, humans).map(a => a.id)
  return { action: 'send', data: { id: crypto.randomUUID(), text: body, mentions, replyTo } }
}

export function applyLocal(session: CollabSession, room: RoomSnapshot, me: number, command: RoomAction, actors: TeamActor[] = []): RoomRecord {
  const record: RoomRecord = { invitedIds: room.invitedIds, messages: room.messages, readThrough: room.readThrough, preference: room.preference }
  if (command.action === 'prefer') {
    record.preference = { ...room.preference, ...command.data }
  } else if (command.action === 'read') {
    const { through } = command.data
    if (!Number.isSafeInteger(through) || through < 0 || through > (room.messages.at(-1)?.seq ?? 0))
      throw Error('已读位置无效')
    record.readThrough = Math.max(room.readThrough, through)
  } else if (command.action === 'file') {
    if (!room.isMember || room.readOnly) throw Error('仅群成员可发言')
    const { id, attachment } = command.data
    const prior = room.messages.find(m => m.id === id)
    if (prior) {
      // The IndexedDB transaction has already checked the bytes for this message.
      if (prior.kind !== 'file' || prior.actorId !== me || prior.attachment?.name !== attachment.name ||
          prior.attachment.size !== attachment.size || prior.attachment.format !== attachment.format)
        throw Error('消息编号已使用')
      return record
    }
    record.messages = [...room.messages, {
      id, attachment, text: attachment.name, kind: 'file', actorId: me, stageId: session.stages[session.stageIndex]?.id,
      seq: (room.messages.at(-1)?.seq ?? 0) + 1, createdAt: new Date().toISOString(), mentions: [], received: false,
    }]
  } else if (command.action === 'send') {
    if (!room.isMember) throw Error('仅群成员可发言')
    const { replyTo, id } = command.data
    const prior = room.messages.find(m => m.id === id)
    if (prior) {
      if (prior.actorId !== me || prior.text !== command.data.text || prior.replyTo !== replyTo ||
        prior.mentions.join(',') !== command.data.mentions.join(',')) throw Error('消息编号已使用')
      return record
    }
    const reply = room.messages.find(m => m.id === replyTo) ?? session.messages.find(m => m.id === replyTo)
    if (replyTo && !reply) throw Error('引用消息不属于当前群')
    const next: RoomMessage = {
      stageId: session.stages[session.stageIndex]?.id,
      ...command.data, kind: 'message', actorId: me, seq: (room.messages.at(-1)?.seq ?? 0) + 1,
      createdAt: new Date().toISOString(), replyActorId: reply?.actorId, received: false,
    }
    record.messages = [...room.messages, next]
  } else if (command.action === 'invite' || command.action === 'remove') {
    const { actorId } = command.data
    const member = actors.find(a => a.id === me && a.enabled && a.kind === 'human')
    const bot = actors.find(a => a.id === actorId && a.enabled && a.kind === 'bot' &&
      a.teamId === member?.teamId && ['custom', 'grok'].includes(a.botEngine ?? ''))
    if (!room.isMember || !room.canManage || !bot || room.readOnly || (command.action === 'invite' &&
        (session.workflowSnapshot?.allowGuestBots === false || room.memberIds.includes(actorId))) ||
        (command.action === 'remove' && !room.invitedIds.includes(actorId)))
      throw Error('当前临时 Bot 不可用')
    record.invitedIds = command.action === 'invite' ? [...room.invitedIds, actorId] : room.invitedIds.filter(id => id !== actorId)
  } else throw Error('本机群聊无法邀请其他账号')
  return record
}
