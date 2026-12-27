import { partText, type MessagePart } from './message-part'
import type { CollabSession } from './types'
import type { RoomMessage } from './room-model'

export function replyPartText(session: CollabSession, id: string, part: MessagePart) {
  const message = session.messages.find(item => item.id === id)
  return message && partText(session, message, part)
}

export function discussionText(session: CollabSession, message: RoomMessage) {
  return message.kind === 'message' ? readDiscussionReply(session, message.replyTo, message.text).text : message.text
}

function quoteLine(session: CollabSession, id: string, part: MessagePart) {
  const source = replyPartText(session, id, part)
  if (!source?.trim()) return
  // Keep the excerpt readable on clients without partial quotes and outside @ routing.
  const plain = source.trim().replace(/\s+/gu, ' ').replaceAll('@', '＠')
  const chars = Array.from(plain)
  const excerpt = chars.length > 120 ? chars.slice(0, 120).join('') + '…' : plain
  const number = part.kind === 'unchecked' ? '[' + (part.index + 1) + '] ' : ''
  return '> ' + number + excerpt
}

export function discussionReply(session: CollabSession, id: string | undefined, part: MessagePart | undefined, body: string) {
  if (!part || !body.trim()) return body
  const line = id && quoteLine(session, id, part)
  return line ? line + '\n' + body : ''
}

export function readDiscussionReply(session: CollabSession, id: string | undefined, text: string): {
  part?: MessagePart, text: string
} {
  if (!id || !text.startsWith('> ')) return { text }
  const end = text.indexOf('\n')
  if (end < 0 || !text.slice(end + 1).trim()) return { text }
  const line = text.slice(0, end)
  const source = session.messages.find(item => item.id === id)
  if (!source) return { text }
  // A normal reply can begin with a Markdown blockquote. Only consume an exact match.
  const candidates: MessagePart[] = []
  if (source.docId) candidates.push({ kind: 'document', docId: source.docId })
  const number = /^> \[([1-9]\d*)\] /.exec(line)
  if (number) candidates.push({ kind: 'unchecked', index: Number(number[1]) - 1 })
  const part = candidates.find(candidate => quoteLine(session, id, candidate) === line)
  return part ? { part, text: text.slice(end + 1) } : { text }
}
