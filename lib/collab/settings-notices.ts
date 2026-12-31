import type { Room, RoomMessage } from './room-model'
import type { NoticeSettings } from './settings'
import type { CollabMessage, CollabSession } from './types'

export interface GroupNotice {
  session: CollabSession
  id: string
  kind: 'failed' | 'completed' | 'message' | 'invite' | 'file' | 'intervention' | 'step'
  message?: RoomMessage
  activity?: CollabMessage
  text?: string
  createdAt: string
  read?: boolean
}

export function statusMessage(session: CollabSession) {
  return session.messages.findLast(message => !message.consultationId && !message.reviewAction && message.commentIndex == null &&
    !message.advice && !message.intervention)
}

export function groupNotices(sessions: CollabSession[], rooms: Record<string, Room>, settings: NoticeSettings,
  seen: Record<string, string>, actorId?: number, includeRead = false) {
  const notices: GroupNotice[] = []
  if (settings.mode === 'tasks') return notices
  for (const session of sessions) {
    const room = rooms[session.id]
    if (!room?.isMember || room.preference.muted) continue
    const messages = settings.mode === 'all' || (includeRead && actorId)
      ? room.messages.filter(m => m.received && (includeRead || m.seq > room.readThrough) &&
        (settings.mode === 'all' || !!actorId && (m.mentions.includes(actorId) || m.replyActorId === actorId)))
      : room.notices
    for (const message of messages) {
      notices.push({ session, message, id: message.id, kind: message.kind, createdAt: message.createdAt,
        read: message.seq <= room.readThrough })
    }
    const status = session.status
    const last = statusMessage(session)
    const cursor = session.messages.findIndex(m => m.id === seen[session.id])
    if ((status === 'failed' || status === 'completed') && settings[status] && last) {
      const read = session.messages.indexOf(last) <= cursor
      if (includeRead || !read) notices.push({ session, id: last.id, activity: last, kind: status, createdAt: last.createdAt, read })
    }
    if (actorId && room.invitedIds.includes(actorId)) continue
    const gate = session.gate
    const pending = gate && session.messages.findLast(m => m.id === gate.id ||
      (m.stageIndex === session.stageIndex && m.intervention?.kind === 'assign' && m.intervention.targetId === gate.ownerActorId))
    if (pending && gate && gate.ownerActorId !== actorId && settings.intervention !== false) {
      const read = session.messages.indexOf(pending) <= cursor
      if (includeRead || !read) notices.push({ session, id: pending.id, activity: pending,
        kind: 'intervention', text: gate.reason, createdAt: pending.createdAt, read })
    }
    if (settings.steps) {
      for (let i = includeRead ? 0 : cursor + 1; i < session.messages.length; i++) {
        const m = session.messages[i]
        const stage = session.stages[m.stageIndex ?? -1]
        if (!stage || m.type !== 'summary' || m.consultationId || m.advice || m.commentIndex != null ||
          m.actorId !== stage.actorId || m.id === last?.id && status === 'completed' && settings.completed) continue
        notices.push({ session, id: m.id, activity: m, kind: 'step', text: stage.title + ' · ' + m.text, createdAt: m.createdAt, read: i <= cursor })
      }
    }
  }
  return notices.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}
