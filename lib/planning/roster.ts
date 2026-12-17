import { rememberProfiles } from '../cloud/desktop-profile'
import { useTeamStore } from '../cloud/team-store'
import type { TeamActor } from '../cloud/types'
import type { Command } from './types'
import { loadLocalTeamSnapshot, writeLocal } from '../cloud/local-team-store'

export type Profiles = Record<number, Pick<TeamActor, 'displayName' | 'enabled' | 'jobs'> & { handoffSuccessorId?: number }>
export function rosterPatch(profiles: Profiles, cmd: Command) {
  if (cmd.kind !== 'depart' && cmd.kind !== 'profile') return
  const a = useTeamStore.getState().actors.find((x) => x.id === cmd.actorId)!
  profiles[a.id] =
    cmd.kind === 'depart'
      ? { displayName: a.displayName, jobs: a.jobs, enabled: false, handoffSuccessorId: cmd.replacementId }
      : { displayName: cmd.displayName.trim(), jobs: cmd.jobs, enabled: true }
}

// Authoritative profile changes are in the same durable commit as the handover.
// Reapply them to the legacy directory cache after interruption.
export function syncRoster(profiles?: Profiles) {
  if (!profiles || !Object.keys(profiles).length) return
  const { activeTeamId, actors, squads, invites } = useTeamStore.getState()
  rememberProfiles(activeTeamId, profiles)
  const update = (actor: TeamActor) => (actor.teamId === activeTeamId ? { ...actor, ...profiles[actor.id] } : actor)
  const keep = (id: number) => profiles[id]?.enabled !== false
  const clean = (s: (typeof squads)[number]) => (s.teamId === activeTeamId ? { ...s, actorIds: s.actorIds.filter(keep) } : s)
  const valid = (i: (typeof invites)[number]) => i.teamId !== activeTeamId || keep(i.targetActorId ?? 0)
  if (typeof window !== 'undefined') {
    const snap = loadLocalTeamSnapshot()
    writeLocal({
      ...snap,
      actors: snap.actors.map(update),
      squads: snap.squads.map(clean),
      invites: snap.invites.filter(valid),
    })
  }
  useTeamStore.setState({ actors: actors.map(update), squads: squads.map(clean), invites: invites.filter(valid) })
}
