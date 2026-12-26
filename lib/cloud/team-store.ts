'use client'
import { t } from '../i18n'
import { commitLocal, desktopProfile, rememberSpace } from './desktop-profile'
import { create } from 'zustand'
import { readableError } from '../utils'
import { validPiModel } from './bot-model-options'
import { addLocalMember, loadLocalTeamSnapshot, createInviteToken, createLocalInvite, createLocalTeam, createLocalWorkflow,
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
import type { TeamInvite, TeamRole } from './types'
import { buildStarterWorkflow, sanitizeIssuePrefix } from './workflow-templates'
import type { TeamStoreState } from './team-state'
import { changeWorkflow } from './workflow-change'
async function publishLocal(snap: Parameters<typeof commitLocal>[0], set: (state: Partial<TeamStoreState>) => void,
  get: () => TeamStoreState) {
  const epoch = selection
  const saved = desktopProfile() ? await commitLocal(snap) : snap
  if (epoch === selection) set(sliceLocalSnapshot(saved, get().activeTeamId))
}
function canLeaveWorkspace() {
  return typeof document === 'undefined' || !document.querySelector('[data-workspace-dirty="true"]')
    || window.confirm(t('有未保存的草稿，仍要切换并放弃更改吗？'))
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
      const snap = loadLocalTeamSnapshot()
      const saved = desktopProfile() ? await rememberSpace(teamId) : snap
      if (id === selection) set(selectLocalTeam(teamId, saved))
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
    if (!cleanName) throw new Error(t('请输入小团队名称'))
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
    const saved = desktopProfile() ? await commitLocal({ ...snap, activeTeamId: teamId }) : snap
    if (selection === token) set(selectLocalTeam(teamId, saved))
    return teamId
  },
  async addPlaceholderMember(name, email = '', targetSquadIds = []) {
    const { activeTeamId, teams } = get()
    const clean = name.trim()
    if (!clean) throw new Error(t('请输入成员名字'))
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      await addCloudPlaceholderMember(activeTeamId, clean, email.trim(), targetSquadIds)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    await publishLocal(addLocalMember(activeTeamId, clean, email.trim(), targetSquadIds), set, get)
  },
  async updateMemberRole(actorId, role) {
    const { activeTeamId, teams, actors } = get()
    const actor = actors.find(a => a.id === actorId)
    const team = teams.find(t => t.id === activeTeamId)
    if (!actor || actor.kind !== 'human' || actor.role === 'owner') return
    if (team?.source === 'cloud') {
      const epoch = selection
      if (!actor.userId) throw new Error(t('占位成员尚未绑定账号，无法设为管理员'))
      await updateCloudMemberRole(activeTeamId, actor.userId, role)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    await publishLocal(updateLocalMemberRole(actorId, role), set, get)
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
    await publishLocal(snap, set, get)
    return invite
  },
  async acceptInviteToken(token, displayName = '') {
    if (!get().cloudConfigured) throw new Error(t('邀请链接需配置 Supabase 云端后生效'))
    const teamId = await acceptCloudInvite(token, displayName || get().user?.name || '')
    await get().bootstrap()
    await get().selectTeam(teamId)
    return teamId
  },
  async saveBot(input) {
    if (input.botEngine === 'pi' && input.botConfig?.modelOverride && !validPiModel(input.botConfig.modelOverride))
      throw Error(t('请输入有效的 provider/model'))
    if (!input.displayName.trim()) throw new Error(t('请填写 Bot 名称'))
    const team = get().teams.find(t => t.id === input.teamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const bot = await saveCloudBot(input)
      try {
        const details = await loadCloudTeamDetails(input.teamId, team.role)
        if (selection === epoch && get().activeTeamId === input.teamId) set(details)
      } catch {
        // The write already succeeded. A failed refresh must not invite a second insert.
        if (selection === epoch && get().activeTeamId === input.teamId) {
          const actors = get().actors
          set({ actors: actors.some(actor => actor.id === bot.id)
            ? actors.map(actor => actor.id === bot.id ? { ...actor, ...bot } : actor) : [...actors, bot] })
        }
      }
      return bot.id
    }
    const { snap, id } = saveLocalBot(input)
    await publishLocal(snap, set, get)
    return id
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
    await publishLocal(toggleLocalBot(actorId, enabled), set, get)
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
    await publishLocal(removeLocalActor(actorId), set, get)
  },
  async saveSquad(input) {
    if (input.teamId !== get().activeTeamId) throw new Error(t('当前空间已变化，请重新打开小队'))
    if (!input.name.trim()) throw new Error(t('请填写小团队名称'))
    const team = get().teams.find(t => t.id === input.teamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const id = await saveCloudSquad(input)
      const details = await loadCloudTeamDetails(input.teamId, team.role)
      if (selection===epoch && get().activeTeamId === input.teamId) set(details)
      return id
    }
    const { snap, squad } = saveLocalSquad(input)
    await publishLocal(snap, set, get)
    return squad.id
  },
  async toggleSquadActor(squadId, actorId, add) {
    const { activeTeamId, teams, squads } = get()
    const squad = squads.find(s => s.id === squadId)
    if (!squad) return
    const team = teams.find(t => t.id === activeTeamId)
    if (team?.source === 'cloud') {
      const epoch = selection
      const exists = squad.actorIds.includes(actorId)
      await toggleCloudSquadActor(activeTeamId, squadId, actorId, add ?? !exists)
      const details = await loadCloudTeamDetails(activeTeamId, team.role)
      if (selection===epoch && get().activeTeamId === activeTeamId) set(details)
      return
    }
    await publishLocal(toggleLocalSquadActor(squadId, actorId, add), set, get)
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
    await publishLocal(removeLocalSquad(squadId), set, get)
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
    await publishLocal(saveLocalWorkflow(workflow), set, get)
  },
  async createWorkflow(name, description) {
    const { activeTeamId, teams, actors } = get()
    const clean = name.trim() || t('新建 Bot 编排流')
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
    await publishLocal(snap, set, get)
    return workflow
  },
  async setDefaultWorkflow(id) { await changeWorkflow(id, 'default', publishLocal, () => selection) },
  async deleteWorkflow(id) { await changeWorkflow(id, 'delete', publishLocal, () => selection) },
}))
export function isTeamAdminRole(role?: TeamRole): boolean {
  return role === 'owner' || role === 'admin'
}
