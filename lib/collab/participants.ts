import type { CollabSession } from './types'

export function memberDuties(s: CollabSession, actor: number) {
  return s.stages.flatMap((stage, index) => {
    const executes = stage.actorId === actor || Object.values(stage.targetActors ?? {}).includes(actor)
    const approves = stage.approverId === actor
    if (!executes && !approves) return []
    return [{ index, title: stage.title, approves, confirms: ['freeze', 'review'].includes(stage.slot) }]
  })
}

function assigned(s: CollabSession, actor: number) {
  return s.creatorActorId === actor || s.stages.some(stage => stage.actorId === actor ||
    stage.approverId === actor || Object.values(stage.targetActors ?? {}).includes(actor))
}

export function flowParticipant(s: CollabSession, actor: number, invitedIds: number[] = []) {
  return !!actor && !invitedIds.includes(actor) &&
    (!s.creatorActorId || assigned(s, actor) || s.gate?.ownerActorId === actor)
}

export function canReceiveTransfer(s: CollabSession, actor: number, invitedIds: number[] = []) {
  return !!actor && !invitedIds.includes(actor) && (!s.creatorActorId || assigned(s, actor))
}
