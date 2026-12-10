'use client'

import { create } from 'zustand'
import { readableError } from '../utils'
import {
  addLocalMember, createInviteToken, createLocalInvite, createLocalTeam, createLocalWorkflow,
  loadLocalTeamSnapshot, removeLocalActor, removeLocalSquad, saveLocalBot, saveLocalSquad,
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
  createTeam: (name: string, prefix: string) => Promise<number>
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

let authListening = false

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
    const cloudConfigured = isSupabaseConfigured()
    set({ cloudConfigured, error: '' })
    if (!cloudConfigured) {
      set(sliceLocalSnapshot(loadLocalTeamSnapshot()))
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
      set({ user })
      if (!user) {
        set(sliceLocalSnapshot(loadLocalTeamSnapshot()))
        return
      }
      const cloudTeams = await loadCloudTeams(user)
      if (!cloudTeams.length) {
        set({ ...sliceLocalSnapshot(loadLocalTeamSnapshot()), user, initialized: true })
        return
      }
      const target = cloudTeams.find(t => t.id === get().activeTeamId) ?? cloudTeams[0]
      const details = await loadCloudTeamDetails(target.id, target.role)
      set({ initialized: true, user, teams: cloudTeams, activeTeamId: target.id, ...details, error: '' })
    } catch (problem) {
      set({ ...sliceLocalSnapshot(loadLocalTeamSnapshot()), error: readableError(problem) })
    }
  },

  async selectTeam(teamId) {
    const team = get().teams.find(t => t.id === teamId)
    if (!team) return
    if (team.source === 'local') {
      set(sliceLocalSnapshot(selectLocalTeam(teamId)))
      return
    }
    set({ busy: true, error: '' })
    try {
      set({ activeTeamId: teamId, ...await loadCloudTeamDetails(teamId, team.role) })
    } finally {
      set({ busy: false })
    }
  },

  async createTeam(name, prefix) {
    const { user, cloudConfigured } = get()
    const cleanName = name.trim()
    const cleanPrefix = sanitizeIssuePrefix(prefix)
    if (!cleanName) throw new Error('请输入小团队名称')
    if (cloudConfigured && user) {
      const teamId = await createCloudTeam(cleanName, cleanPrefix, user.name)
      const teams = await loadCloudTeams(user)
      const created = teams.find(t => t.id === teamId)
      set({ teams, activeTeamId: teamId, ...await loadCloudTeamDetails(teamId, created?.role ?? 'owner') })
      return teamId
    }
    const { snap, teamId } = createLocalTeam(cleanName, cleanPrefix)
    set(sliceLocalSnapshot(snap))
    return teamId
  },

  async addPlaceholderMember(name, email = '', targetSquadIds = []) {
    const { activeTeamId, teams } = get()
    const clean = name.trim()
    if (!clean) throw new Error('请输入成员名字')
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      await addCloudPlaceholderMember(activeTeamId, clean, email.trim(), targetSquadIds)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(addLocalMember(activeTeamId, clean, email.trim(), targetSquadIds)))
  },

  async updateMemberRole(actorId, role) {
    const { activeTeamId, teams, actors } = get()
    const actor = actors.find(a => a.id === actorId)
    const team = teams.find(t => t.id === activeTeamId)
    if (!actor || actor.kind !== 'human' || actor.role === 'owner') return
    if (team?.source === 'cloud') {
      if (!actor.userId) throw new Error('占位成员尚未绑定账号，无法设为管理员')
      await updateCloudMemberRole(activeTeamId, actor.userId, role)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(updateLocalMemberRole(actorId, role)))
  },

  async createInvite(role, targetActorId, targetSquadIds = []) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    const token = createInviteToken()
    const expiresAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString()
    if (team?.source === 'cloud') {
      const id = await createCloudInvite(activeTeamId, token, role, expiresAt, targetActorId, targetSquadIds)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return { id, teamId: activeTeamId, token, role, targetActorId, targetSquadIds, expiresAt }
    }
    const { snap, invite } = createLocalInvite(activeTeamId, token, role, expiresAt, targetActorId, targetSquadIds)
    set(sliceLocalSnapshot(snap))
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
      await saveCloudBot(input)
      set(await loadCloudTeamDetails(input.teamId, team.role))
      return
    }
    set(sliceLocalSnapshot(saveLocalBot(input)))
  },

  async toggleBot(actorId, enabled) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      await toggleCloudBot(actorId, enabled)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(toggleLocalBot(actorId, enabled)))
  },

  async removeActor(actorId) {
    const { activeTeamId, teams, actors } = get()
    const actor = actors.find(a => a.id === actorId)
    if (!actor || actor.role === 'owner') return
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      await removeCloudActor(activeTeamId, actor)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(removeLocalActor(actorId)))
  },

  async saveSquad(input) {
    if (!input.name.trim()) throw new Error('请填写小团队名称')
    const team = get().teams.find(t => t.id === input.teamId)
    if (team?.source === 'cloud') {
      const id = await saveCloudSquad(input)
      set(await loadCloudTeamDetails(input.teamId, team.role))
      return id
    }
    const { snap, squad } = saveLocalSquad(input)
    set(sliceLocalSnapshot(snap))
    return squad.id
  },

  async toggleSquadActor(squadId, actorId) {
    const { activeTeamId, teams, squads } = get()
    const squad = squads.find(s => s.id === squadId)
    if (!squad) return
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const exists = squad.actorIds.includes(actorId)
      await toggleCloudSquadActor(activeTeamId, squadId, actorId, !exists)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(toggleLocalSquadActor(squadId, actorId)))
  },

  async removeSquad(squadId) {
    const { activeTeamId, teams } = get()
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      await removeCloudSquad(squadId)
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return
    }
    set(sliceLocalSnapshot(removeLocalSquad(squadId)))
  },

  async saveWorkflow(workflow) {
    const team = get().teams.find(t => t.id === workflow.teamId)
    if (team?.source === 'cloud') {
      const saved = await saveCloudWorkflow(workflow)
      const details = await loadCloudTeamDetails(workflow.teamId, team.role)
      set({ ...details, workflows: details.workflows.map(w => w.id === saved.id ? saved : w) })
      return
    }
    set(sliceLocalSnapshot(saveLocalWorkflow(workflow)))
  },

  async createWorkflow(name, description) {
    const { activeTeamId, teams, actors } = get()
    const clean = name.trim() || '新建 Bot 编排流'
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const starter = buildStarterWorkflow(activeTeamId, actors.filter(a => a.kind === 'bot'), 0)
      const saved = await saveCloudWorkflow({ ...starter, name: clean, description: description.trim(), isDefault: false })
      set(await loadCloudTeamDetails(activeTeamId, team.role))
      return saved
    }
    const { snap, workflow } = createLocalWorkflow(activeTeamId, clean, description.trim())
    set(sliceLocalSnapshot(snap))
    return workflow
  },
}))

export function isTeamAdminRole(role?: TeamRole): boolean {
  return role === 'owner' || role === 'admin'
}
