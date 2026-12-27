import type { CollabMessage, CollabSession } from './types'

export type MessagePart =
  | { kind: 'document', docId: string }
  | { kind: 'unchecked', index: number }

// Resolve against the original card. A newer document or a missing item
// must never change the subject of a reply or a queued consultation.
export function partText(session: CollabSession, message: CollabMessage, part: MessagePart): string | undefined {
  if (message.type !== 'summary' || !part) return
  if (part.kind === 'document' && part.docId && message.docId === part.docId) {
    const doc = session.docs.find(item => item.id === part.docId)
    if (doc) return doc.title + ' v' + doc.version + (doc.summary ? '\n' + doc.summary : '')
  }
  if (part.kind === 'unchecked' && Number.isSafeInteger(part.index) && part.index >= 0) {
    const item = message.unverifiedItems?.[part.index]
    if (typeof item === 'string' && item.trim()) return item
  }
}
