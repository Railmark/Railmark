'use client'
import { create } from 'zustand'
import { readableError } from '../utils'
import {
  addLocalMember, createInviteToken, createLocalInvite, createLocalTeam, createLocalWorkflow,
  removeLocalActor, removeLocalSquad, saveLocalBot, saveLocalSquad,
  saveLocalWorkflow, selectLocalTeam, sliceLocalSnapshot, toggleLocalBot,
  toggleLocalSquadActor, updateLocalMemberRole,
} from './local-team-store'
import { removeCloudSquad, saveCloudSquad, toggleCloudSquadActor } from './squad-repository'
import { getSupabase, isSupabaseConfigured, mapAuthUser } from './supabase-client'
import {
  acceptCloudInvite, addCloudPlaceholderMember, createCloudInvite, createCloudTeam, loadCloudTeamDetails,
  loadCloudTeams, removeCloudActor, saveCloudBot, saveCloudWorkflow, toggleCloudBot, updateCloudMemberRole,
} from './team-repository'
import type { CloudUser, SaveBotInput, SaveSquadInput, Team, TeamActor, TeamInvite, TeamRole, TeamSquad, TeamWorkflow } from './types'
import { buildStarterWorkflow, sanitizeIssuePrefix } from './workflow-templates'
interface TeamStoreState {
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
  saveBot: (input: SaveBotInput) => Promise<void>
  toggleBot: (actorId: number, enabled: boolean) => Promise<void>
  removeActor: (actorId: number) => Promise<void>
  saveSquad: (input: SaveSquadInput) => Promise<number>
  toggleSquadActor: (squadId: number, actorId: number) => Promise<void>
  removeSquad: (squadId: number) => Promise<void>
  saveWorkflow: (workflow: TeamWorkflow) => Promise<void>
  createWorkflow: (name: string, description: string) => Promise<TeamWorkflow>
}
function canLeaveWorkspace() {
  return typeof document === 'undefined' || !document.querySelector('[data-workspace-dirty="true"]')
    || window.confirm('有未保存的草稿，仍要切换并放弃更改吗？')
}
let authListening = false
let selection = 0
export const useTeamStore = create<TeamStoreState>((set, get) => ({
  initialized: false,
  cloudConfigured: isSupabaseConfigured(),
  user: null,
  teams: [],
  activeTeamId: 1,
  actors: [],
  squads: [],
  workflows: [],
  invites: [],
  busy: false,
  error: '',
  async bootstrap() {
    const id = ++selection
    const cloudConfigured = isSupabaseConfigured()
    set({ cloudConfigured, error: '' })
    if (!cloudConfigured) {
      set(selectLocalTeam())
      return
    }
    const sb = getSupabase()
    if (!authListening) {
      authListening = true
      sb.auth.onAuthStateChange(event => {
        if (event !== 'INITIAL_SESSION') void get().bootstrap()
      })
    }
    try {
      const { data } = await sb.auth.getUser()
      const user = mapAuthUser(data.user)
      if (id !== selection) return
      if (user?.id !== get().user?.id) set({ user, teams: [], actors: [], squads: [], invites: [], workflows: [], initialized: false })
      if (!user) {
        set(selectLocalTeam())
        return
      }
      const cloudTeams = await loadCloudTeams(user)
      if (id !== selection) return
      if (!cloudTeams.length) {
        set({ ...selectLocalTeam(), user, initialized: true })
        return
      }
      const target = cloudTeams.find(t => t.id === get().activeTeamId) ?? cloudTeams[0]
      const details = await loadCloudTeamDetails(target.id, target.role)
      if (id === selection) set({ initialized: true, user, teams: cloudTeams, activeTeamId: target.id, ...details, error: '' })
    } catch (problem) {
      if (id === selection) set({ error: readableError(problem), busy:false })
    }
  },
  async selectTeam(teamId) {
    const team = get().teams.find(t => t.id === teamId)
    if (!team || !canLeaveWorkspace()) return
    const id = ++selection
    if (team.source === 'local') {
      set(selectLocalTeam(teamId))
      return
    }
    set({ activeTeamId: teamId, initialized:false, busy: true, error: '', actors: [], squads: [], invites: [], workflows: [] })
    try {
      const details = await loadCloudTeamDetails(teamId, team.role)
      if (id === selection) set({...details,initialized:true})
    } catch (error) {
      if (id === selection) set({ error: readableError(error) })
    } finally {
      if (id === selection) set({ busy: false })
    }
  },
  async createTeam(name, prefix) {
    const { user, cloudConfigured } = get()
    const cleanName = name.trim()
    const cleanPrefix = sanitizeIssuePrefix(prefix)
    if (!cleanName) throw new Error('请输入小团队名称')
    if (!canLeaveWorkspace()) return
    const token = ++selection
    if (cloudConfigured && user) {
      const teamId = await createCloudTeam(cleanName, cleanPrefix, user.name)
      const teams = await loadCloudTeams(user)
      const created = teams.find(t => t.id === teamId)
      const details = await loadCloudTeamDetails(teamId, created?.role ?? 'owner')
      if (token===selection) set({ teams, activeTeamId:teamId, ...details })
      return teamId
    }
    const { snap, teamId } = createLocalTeam(cleanName, cleanPrefix)
    set(selectLocalTeam(teamId, snap))
    return teamId
  },
  async addPlaceholderMember(name, email = '', targetSquadIds = []) {
    const { activeTeamId, teams } = get()
    const clean = name.trim()
    if (!clean) throw new Error('请输入成员名字')
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await addCloudPlaceholderMember(activeTeamId, clean, email.trim(), targetSquadIds)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(addLocalMember(activeTeamId, clean, email.trim(), targetSquadIds), get().activeTeamId))
  },
  async updateMemberRole(actorId, role) {
    const { activeTeamId, teams, actors } = get()
    const actor = actors.find(a => a.id === actorId)
    const team = teams.find(t => t.id === activeTeamId)
    if (!actor || actor.kind !== 'human' || actor.role === 'owner') return
    if (team?.source === 'cloud') {
      const epoch = selection
      if (!actor.userId) throw new Error('占位成员尚未绑定账号，无法设为管理员')
      await updateCloudMemberRole(activeTeamId, actor.userId, role)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(updateLocalMemberRole(actorId, role), get().activeTeamId))
  },
  async createInvite(role, targetActorId, targetSquadIds = []) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    const token = createInviteToken()
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString()
    if (team?.source === 'cloud') {
      const epoch = selection
      const id = await createCloudInvite(activeTeamId, token, role, expiresAt, targetActorId, targetSquadIds)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return { id, teamId: activeTeamId, token, role, targetActorId, targetSquadIds, expiresAt }
    }
    const { snap, invite } = createLocalInvite(activeTeamId, token, role, expiresAt, targetActorId, targetSquadIds)
    set(sliceLocalSnapshot(snap, get().activeTeamId))
    return invite
  },
  async acceptInviteToken(token, displayName = '') {
    if (!get().cloudConfigured) throw new Error('邀请链接需配置 Supabase 云端后生效')
    const teamId = await acceptCloudInvite(token, displayName || get().user?.name || '')
    await get().bootstrap()
    await get().selectTeam(teamId)
    return teamId
  },
  async saveBot(input) {
    if (!input.displayName.trim()) throw new Error('请填写 Bot 名称')
    const team = get().teams.find(t => t.id === input.teamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await saveCloudBot(input)
      const details = await loadCloudTeamDetails(input.teamId, team.role)
      if (selection===epoch && get().activeTeamId === input.teamId) set(details)
      return
    }
    set(sliceLocalSnapshot(saveLocalBot(input), get().activeTeamId))
  },
  async toggleBot(actorId, enabled) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await toggleCloudBot(actorId, enabled)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(toggleLocalBot(actorId, enabled), get().activeTeamId))
  },
  async removeActor(actorId) {
    const { activeTeamId, teams, actors } = get()
    const actor = actors.find(a => a.id === actorId)
    if (!actor || actor.role === 'owner') return
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await removeCloudActor(activeTeamId, actor)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(removeLocalActor(actorId), get().activeTeamId))
  },
  async saveSquad(input) {
    if (input.teamId !== get().activeTeamId) throw new Error('当前空间已变化，请重新打开小队')
    if (!input.name.trim()) throw new Error('请填写小团队名称')
    const team = get().teams.find(t => t.id === input.teamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const id = await saveCloudSquad(input)
      const details = await loadCloudTeamDetails(input.teamId, team.role)
      if (selection===epoch && get().activeTeamId === input.teamId) set(details)
      return id
    }
    const { snap, squad } = saveLocalSquad(input)
    set(sliceLocalSnapshot(snap, get().activeTeamId))
    return squad.id
  },
  async toggleSquadActor(squadId, actorId) {
    const { activeTeamId, teams, squads } = get()
    const squad = squads.find(s => s.id === squadId)
    if (!squad) return
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const exists = squad.actorIds.includes(actorId)
      await toggleCloudSquadActor(activeTeamId, squadId, actorId, !exists)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(toggleLocalSquadActor(squadId, actorId), get().activeTeamId))
  },
  async removeSquad(squadId) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await removeCloudSquad(activeTeamId,squadId)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    set(sliceLocalSnapshot(removeLocalSquad(squadId), get().activeTeamId))
  },
  async saveWorkflow(workflow) {
    const team = get().teams.find(t => t.id === workflow.teamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const saved = await saveCloudWorkflow(workflow)
      const details = await loadCloudTeamDetails(workflow.teamId, team.role)
      if (epoch===selection && workflow.teamId===get().activeTeamId) set({ ...details, workflows: details.workflows.map(w => w.id === saved.id ? saved : w) })
      return
    }
    set(sliceLocalSnapshot(saveLocalWorkflow(workflow), get().activeTeamId))
  },
  async createWorkflow(name, description) {
    const { activeTeamId, teams, actors } = get()
    const clean = name.trim() || '新建 Bot 编排流'
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const starter = buildStarterWorkflow(activeTeamId, actors.filter(a => a.kind === 'bot'), 0)
      const saved = await saveCloudWorkflow({ ...starter, name: clean, description: description.trim(), isDefault: false })
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return saved
    }
    const { snap, workflow } = createLocalWorkflow(activeTeamId, clean, description.trim())
    set(sliceLocalSnapshot(snap, get().activeTeamId))
    return workflow
  },
}))
export function isTeamAdminRole(role?: TeamRole): boolean {
  return role === 'owner' || role === 'admin'
}
