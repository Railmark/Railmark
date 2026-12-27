import { useTeamStore } from '../cloud/team-store'

// Team accounts can participate in discussion before an editable human seat is linked.
export function useCommentOnly() {
  return useTeamStore(s => {
    const team = s.teams.find(t => t.id === s.activeTeamId)
    return team?.source === 'cloud' && (!s.user || !s.actors.some(a =>
      a.teamId === team.id && a.enabled && a.kind === 'human' && a.userId === s.user?.id))
  })
}
