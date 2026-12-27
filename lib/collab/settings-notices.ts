import type { Room, RoomMessage } from './room-model'
import type { NoticeSettings } from './settings'
import type { CollabSession } from './types'

export interface GroupNotice {
  session: CollabSession
  id: string
  kind: 'failed' | 'completed' | 'message' | 'invite' | 'file' | 'intervention' | 'step'
  message?: RoomMessage
  text?: string
  createdAt: string
}

export function statusMessage(session: CollabSession) {
  return session.messages.findLast(message => !message.consultationId && !message.reviewAction && message.commentIndex == null &&
    !message.advice && !message.intervention)
}

export function groupNotices(sessions: CollabSession[], rooms: Record<string, Room>, settings: NoticeSettings,
  seen: Record<string, string>, actorId?: number) {
  const notices: GroupNotice[] = []
  if (settings.mode === 'tasks') return notices
  for (const session of sessions) {
    const room = rooms[session.id]
    if (!room?.isMember || room.preference.muted) continue
    const messages = settings.mode === 'all'
      ? room.messages.filter(message => message.received && message.seq > room.readThrough)
      : room.notices
    for (const message of messages) {
      notices.push({ session, message, id: message.id, kind: message.kind, createdAt: message.createdAt })
    }
    const status = session.status
    const last = statusMessage(session)
    const cursor = session.messages.findIndex(m => m.id === seen[session.id])
    if ((status === 'failed' || status === 'completed') && settings[status] && last && session.messages.indexOf(last) > cursor)
      notices.push({ session, id: last.id, kind: status, createdAt: last.createdAt })
    if (actorId && room.invitedIds.includes(actorId)) continue
    const gate = session.gate
    const pending = gate && session.messages.findLast(m => m.id === gate.id ||
      (m.stageIndex === session.stageIndex && m.intervention?.kind === 'assign'))
    if (pending && gate?.ownerActorId !== actorId && settings.intervention !== false && session.messages.indexOf(pending) > cursor)
      notices.push({ session, id: pending.id, kind: 'intervention', text: gate?.reason, createdAt: pending.createdAt })
    if (settings.steps) {
      for (const m of session.messages.slice(cursor + 1)) {
        const stage = session.stages[m.stageIndex ?? -1]
        if (!stage || m.type !== 'summary' || m.consultationId || m.advice || m.commentIndex != null ||
          m.actorId !== stage.actorId || m.id === last?.id && status === 'completed' && settings.completed) continue
        notices.push({ session, id: m.id, kind: 'step', text: stage.title + ' · ' + m.text, createdAt: m.createdAt })
      }
    }
  }
  return notices.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}
