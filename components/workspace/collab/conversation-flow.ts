import { isConsultationCanceled, remaining } from '@/lib/collab/consultation'
import { sessionProgress } from '@/lib/collab/session-progress'
import type { RoomMessage } from '@/lib/collab/room-model'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

export type Entry = CollabMessage | RoomMessage
export type Fold = { entries: CollabMessage[], titles: string[] }

// Keep the latest document or final result in view. A discussion, return or
// intervention splits the fold so that the original timeline stays intact.
export function history(session: CollabSession, messages: Entry[], me: number) {
  const nodes = sessionProgress(session, me).nodes.filter(node => node.status === 'completed' && node.output)
  const latest = nodes.at(-1)
  const keepLatest = latest?.output?.docId || session.status === 'completed'
  const eligible = new Map((keepLatest ? nodes.slice(0, -1) : nodes).map(node => [node.index, node]))
  const sections: (Entry | Fold)[] = []
  let entries: CollabMessage[] = []
  function flush() {
    const titles = entries.flatMap(entry => {
      const node = eligible.get(entry.stageIndex!)
      return node && entry === node.output ? [node.stage.title] : []
    })
    if (titles.length > 1) sections.push({ entries, titles })
    else sections.push(...entries)
    entries = []
  }
  for (const entry of messages) {
    const node = 'seq' in entry || entry.stageIndex == null ? undefined : eligible.get(entry.stageIndex)
    if (node && !('seq' in entry) && !entry.consultationId && !entry.advice && !entry.intervention &&
      entry.commentIndex == null && entry.returnTo == null && !entry.stateApplication && !entry.reviewAction &&
      (entry === node.output || entry === node.approval || entry.type === 'plan' || entry.type === 'question' || entry.answerTo)) {
      entries.push(entry)
    } else {
      flush()
      sections.push(entry)
    }
  }
  flush()
  return sections
}

export function consultationProgress(session: CollabSession, opening: CollabMessage, busy: boolean) {
  const recipients = opening.recipients ?? []
  const pending = remaining(session, opening)
  const last = session.messages.findLast(message => message.consultationId === opening.id)
  const current = last?.stageIndex != null && pending.includes(last.stageIndex) ? last : undefined
  const active = busy && current?.type === 'plan' ? current.stageIndex : undefined
  const failure = !busy && current?.type === 'failed' ? current : undefined
  return {
    total: recipients.length,
    answered: answeredRecipients(session, opening),
    pending,
    active,
    failure,
    waiting: pending.filter(index => index !== active && index !== failure?.stageIndex),
  }
}

function answeredRecipients(session: CollabSession, opening: CollabMessage) {
  const replies = new Set(session.messages.filter(message => message.consultationId === opening.id &&
    message.type === 'summary').map(message => message.stageIndex))
  return (opening.recipients ?? []).filter(index => replies.has(index))
}

export function canceledRecipients(session: CollabSession, cancellation: CollabMessage) {
  const opening = session.messages.find(message => message.id === cancellation.consultationId)
  if (!opening?.recipients?.length) return []
  const answered = new Set(answeredRecipients(session, opening))
  return opening.recipients.filter(index => !answered.has(index))
}

export function consultationBoundary(session: CollabSession) {
  const gate = session.messages.findIndex(message => message.id === session.gate?.id)
  if (gate < 0) return
  return session.messages.slice(gate + 1).find(message => message.consultationId && message.type === 'human' &&
    !isConsultationCanceled(session, message))?.id
}
