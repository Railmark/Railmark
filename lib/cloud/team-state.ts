import type { CloudUser, SaveBotInput, SaveSquadInput, Team, TeamActor, TeamInvite, TeamRole, TeamSquad, TeamWorkflow } from './types'

export interface TeamStoreState {
  initialized: boolean
  cloudConfigured: boolean
  user: CloudUser | null
  teams: Team[]
  activeTeamId: number
  actors: TeamActor[]
  squads: TeamSquad[]
  workflows: TeamWorkflow[]
  invites: TeamInvite[]
  busy: boolean
  error: string
  bootstrap: () => Promise<void>
  selectTeam: (teamId: number) => Promise<void>
  createTeam: (name: string, prefix: string) => Promise<number | undefined>
  addPlaceholderMember: (name: string, email?: string, targetSquadIds?: number[]) => Promise<void>
  updateMemberRole: (actorId: number, role: 'admin' | 'member') => Promise<void>
  createInvite: (role: 'admin' | 'member', targetActorId?: number, targetSquadIds?: number[]) => Promise<TeamInvite>
  acceptInviteToken: (token: string, displayName?: string) => Promise<number>
  saveBot: (input: SaveBotInput) => Promise<number>
  toggleBot: (actorId: number, enabled: boolean) => Promise<void>
  removeActor: (actorId: number) => Promise<void>
  saveSquad: (input: SaveSquadInput) => Promise<number>
  toggleSquadActor: (squadId: number, actorId: number, add?: boolean) => Promise<void>
  removeSquad: (squadId: number) => Promise<void>
  saveWorkflow: (workflow: TeamWorkflow) => Promise<void>
  createWorkflow: (name: string, description: string) => Promise<TeamWorkflow>
  setDefaultWorkflow: (id: number) => Promise<void>
  deleteWorkflow: (id: number) => Promise<void>
}
