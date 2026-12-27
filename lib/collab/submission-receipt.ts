import type { CollabMessage, CollabSession, OnSubmissionSaved } from './types'

function submittedBy(message: CollabMessage | undefined, actorId: number) {
  return message?.type === 'human' && message.actorId === actorId && !message.consultationId &&
    !message.reviewAction && !message.intervention && !message.stateApplication && message.commentIndex == null
}

export function notifySubmission(before: CollabSession, saved: CollabSession, actorId: number, onSaved?: OnSubmissionSaved) {
  const first = saved.messages[before.messages.length]
  if (onSaved && saved.id === before.id && submittedBy(first, actorId)) {
    // A partial answer or discussion can leave the original gate pending.
    if (before.gate?.id !== saved.gate?.id || saved.status !== 'blocked') {
      try { onSaved(first.id) } catch { /* A view callback cannot interrupt the saved operation. */ }
    }
  }
  return saved
}

export function hasSubmission(session: CollabSession, actorId: number, messageId: string, gateId?: string) {
  const message = session.messages.find(item => item.id === messageId)
  return submittedBy(message, actorId) && message?.answerTo === gateId
}
