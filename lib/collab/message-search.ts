import type { CollabSession, CollabMessage } from './types'
import type { RoomMessage, Room } from './room-model'
import { progress } from './questions'
import { messageText } from './message-text'

type Message = RoomMessage | CollabMessage
export type Search = { keyword?: string, actor?: string, stage?: string, from?: string, until?: string }

function localDate(timestamp: string) {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.valueOf())) return ''
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

export function stageOf(session: CollabSession, message: Message) {
  return 'kind' in message ? session.stages.find(stage => stage.id && stage.id === message.stageId)
    : session.stages[message.stageIndex ?? -1]
}

function indexReplies(messages: CollabMessage[]) {
  const byId = new Map<string, CollabMessage>()
  const byCard = new Map<string, CollabMessage[]>()
  for (const message of messages) {
    if (!message.answers?.length) continue
    byId.set(message.id, message)
    if (!message.answerTo) continue
    const replies = byCard.get(message.answerTo)
    if (replies) replies.push(message)
    else byCard.set(message.answerTo, [message])
  }
  return { byId, byCard }
}

function* visibleText(session: CollabSession, message: Message, hideActiveSheet: boolean, replies: ReturnType<typeof indexReplies>) {
  if ('kind' in message) {
    yield message.text
    return
  }
  if (!message.questions || message.text !== '请按题单补充确认，答完后继续。') yield messageText(message)
  if (message.type === 'summary') yield* message.unverifiedItems ?? []
  const gate = session.status === 'blocked' && session.gate?.id === message.id ? session.gate : undefined
  if (gate && !gate.contract && !hideActiveSheet) yield* message.options ?? []
  if (!message.questions) {
    if (message.type === 'human' && message.answerTo)
      for (const answer of message.answers ?? []) yield answer.answer
    return
  }
  if (gate && (hideActiveSheet || message.questionDocId !== session.docs.findLast(doc => doc.kind === 'requirement')?.id))
    return

  const { visible, answers, skipped, done } = progress({ ...session, messages: replies.byCard.get(message.id) ?? [] }, message)
  if (!done && !visible.length) return
  const active = session.gate?.id === message.id && !done
  const pending = new Set(visible.map(row => row.id))
  const excluded = new Set(skipped.map(row => row.id))
  const submitted = new Map(answers.map(item => [item.id, item.answer]))
  for (const row of message.questions) {
    const answer = submitted.get(row.id)
    if (active && !answer && !pending.has(row.id) && !excluded.has(row.id)) continue
    yield row.question
    if (row.why) yield row.why
    if (row.prior) {
      const { answerId, questionId } = row.prior
      const prior = replies.byId.get(answerId)?.answers?.find(item => item.id === questionId)
      if (prior) yield prior.answer
    }
    if (answer) yield answer
    else if (active && pending.has(row.id)) yield* row.options ?? []
  }
}

function preview(text: string, term: string, index: number) {
  if (!term || text.length <= 120) return text
  const start = Math.max(0, index - 32)
  const end = Math.min(text.length, Math.max(start + 120, index + term.length))
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

export function searchResults(session: CollabSession, messages: Message[], search: Search, hideActiveSheet = false) {
  const term = search.keyword?.trim().toLowerCase() ?? ''
  if (!term && !search.actor && !search.stage && !search.from && !search.until) return []
  const replies = indexReplies(session.messages)
  const results: { message: Message, preview: string }[] = []
  for (const message of messages) {
    if (search.actor && String(message.actorId) !== search.actor) continue
    if (search.stage && stageOf(session, message) !== session.stages[Number(search.stage)]) continue
    const day = localDate(message.createdAt)
    if ((search.from && day < search.from) || (search.until && (!day || day > search.until))) continue
    let match = !term ? '' : undefined
    for (const text of visibleText(session, message, hideActiveSheet, replies)) {
      if (!text) continue
      const index = term ? text.toLowerCase().indexOf(term) : 0
      if (index < 0) continue
      match = preview(text, term, index)
      break
    }
    if (match !== undefined) results.push({ message, preview: match })
  }
  return results.reverse()
}

export function searchMessages(session: CollabSession, messages: Message[], search: Search) {
  return searchResults(session, messages, search).map(result => result.message)
}

export function mentionsOf(sessions: CollabSession[], rooms: Record<string, Room>, me: number) {
  return sessions.flatMap(session => {
    const room = rooms[session.id]
    if (!room?.isMember) return []
    return room.messages.filter(m => m.kind === 'message' && m.received && m.mentions.includes(me))
      .map(message => ({ session, message, read: message.seq <= room.readThrough }))
  }).sort((a, b) => Date.parse(b.message.createdAt) - Date.parse(a.message.createdAt))
}
