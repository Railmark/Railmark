import type { TeamActor } from '../cloud/types'
import type { CollabSession } from './types'

// Private actors are resolved for this one local session only. Never publish them
// through the team store, the invitation pool or cloud actor resolution.
export function sessionActors(s: CollabSession | undefined, actors: TeamActor[], cloud = false) {
  const extra = s?.workflowSnapshot?.privateRoles
  if (!extra || cloud || s.workflowSnapshot?.cloud || extra.requirementId !== s.requirementId) return actors
  return actors.concat(
    extra.bots.filter(
      (b) =>
        b.enabled &&
        b.kind === 'bot' &&
        b.teamId === extra.teamId &&
        actors.some((a) => a.teamId === b.teamId && a.kind === 'human' && a.id === s.creatorActorId && a.enabled) &&
        !actors.some((a) => a.id === b.id) &&
        s.stages.some((stage) => stage.actorId === b.id),
    ),
  )
}
