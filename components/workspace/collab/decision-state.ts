import { progress } from '@/lib/collab/questions'
import type { CollabMessage } from '@/lib/collab/types'
import { latestDoc, type useSession } from './context'

type View = ReturnType<typeof useSession>

export function decisionState(view: View, message?: CollabMessage) {
  const { session, myActorId, readOnly, busy } = view
  const responsible = session.gate?.ownerActorId === myActorId
  const disabled = !responsible || busy || !!readOnly
  const staleQuestions = message?.questions && (view.staleQuestions ||
    message.questionDocId !== latestDoc(session, 'requirement')?.id)
  return { responsible, disabled, staleQuestions }
}

export function dockAction(view: View) {
  const { session, room, roomData } = view
  const gate = session.status === 'blocked' ? session.gate : undefined
  const card = gate && session.messages.find(message => message.id === gate.id)
  const { responsible, disabled, staleQuestions } = decisionState(view, card)
  const canDiscuss = !!roomData?.send && !!room?.isMember && !room.readOnly && !view.consultDraft
  const roomLocked = room && (!room.isMember || room.readOnly)
  if (!disabled && !roomLocked && !staleQuestions && !gate?.approval && view.answerQuestions && card?.questions &&
    card.stageIndex === session.stageIndex && !card.advice && !card.intervention &&
    progress(session, card).visible.length > 0) {
    return { kind: 'questions' as const, anchor: card.id }
  }
  const owner = gate && !responsible ? gate.ownerActorId : undefined
  return canDiscuss ? { kind: 'discussion' as const, owner } : { kind: 'conversation' as const, owner }
}
