import type { TeamStoreState } from '../cloud/team-state'
import type { TeamActor } from '../cloud/types'
import type { Room } from '../collab/room-model'
import type { CollabSession } from '../collab/types'
import type { Workspace } from '../mygo'
import { handoffTasks } from '../planning/handoff-tasks'

type MemberScope = Pick<TeamStoreState, 'actors' | 'teams' | 'activeTeamId' | 'user'>

export function inboxMember({ actors, teams, activeTeamId, user }: MemberScope) {
  const team = teams.find(item => item.id === activeTeamId)
  if (!team) return
  const humans = actors.filter(actor => actor.kind === 'human' && actor.teamId === activeTeamId)
  if (team.source === 'cloud') return humans.find(actor => actor.enabled && user?.id && actor.userId === user.id)
  // Legacy local snapshots may predate the owner marker. Never replace a disabled owner.
  const owner = humans.find(actor => actor.userId === 'local-owner')
  if (owner) return owner.enabled ? owner : undefined
  return humans.find(actor => actor.enabled)
}

export interface MemberWork {
  data: Workspace
  actors: TeamActor[]
  actorId: number
  cloud: boolean
  sessions: CollabSession[]
  rooms?: Record<string, Room>
}

export function workMember({ actors, actorId, cloud }: MemberWork) {
  return actors.find(a => actorId && a.id === actorId && a.kind === 'human' && a.enabled && (!cloud || !!a.userId))
}

export function latestSessions(sessions: CollabSession[]) {
  const latest = new Map<string, CollabSession>()
  for (const session of sessions) {
    if ((latest.get(session.id)?.revision ?? -1) <= session.revision) latest.set(session.id, session)
  }
  return latest
}

export function pendingForMember(input: MemberWork) {
  const { data, actors, actorId, cloud, sessions, rooms } = input
  const actor = workMember(input)
  if (!actor) return { gates: [], handoffs: [] }
  const allowed = new Set(actors.filter(a => a.teamId === actor.teamId && a.enabled
    && a.kind === 'human' && (!cloud || !!a.userId)).map(a => a.id))
  const handoffs = data.planning ? handoffTasks(data, allowed)
    .filter(task => !task.frozen && task.ownerId === actorId) : []
  const requirements = new Map(data.requirements.map(item => [item.id, item]))
  const released = new Set(data.versions.filter(version => version.state === 'released').map(version => version.id))
  const gates = [...latestSessions(sessions).values()].filter(session => {
    if (session.status !== 'blocked' || session.gate?.ownerActorId !== actorId) return false
    const req = requirements.get(session.requirementId)
    if (!req || req.state === 'canceled' || released.has(req.versionId)) return false
    if (req.parentId && requirements.get(req.parentId)?.state === 'canceled') return false
    const room = rooms?.[session.id]
    return !room || (room.isMember && !room.readOnly)
  })
  return { gates, handoffs }
}
