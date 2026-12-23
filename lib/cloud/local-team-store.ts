'use client'

import { t } from '../i18n'
import { desktopProfile, visibleRoster, legacyRosterKey as STORAGE_KEY } from './desktop-profile'
import { isMyGo } from 'mygo-runtime'
import { normalizeBotConfig } from './bot-skills-catalog'
import type { SaveBotInput, SaveSquadInput, Team, TeamActor, TeamInvite, TeamSquad, TeamWorkflow } from './types'
import { BOT_ROLE_PRESETS, buildStarterBots, buildStarterWorkflow, sanitizeIssuePrefix } from './workflow-templates'

const SELECTION_KEY = 'railmark.local-team.v1'

export interface LocalTeamSnapshot {
  profile?: string
  revision?: number
  nextId: number
  activeTeamId: number
  teams: Team[]
  actors: TeamActor[]
  squads: TeamSquad[]
  invites: TeamInvite[]
  workflows: TeamWorkflow[]
}
export function writeLocal(snap: LocalTeamSnapshot): LocalTeamSnapshot {
  if (!desktopProfile() && typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snap))
  }
  return snap
}
function buildStarterSquad(teamId: number, actors: TeamActor[], workflows: TeamWorkflow[], id: number): TeamSquad {
  return {
    id,
    teamId,
    name: t('核心交付小队'),
    issuePrefix: 'CORE',
    description: t('默认原子编组，已包含管理员与基础研发 Bot 机器。'),
    defaultWorkflowId: workflows[0]?.id,
    actorIds: actors.map(a => a.id),
  }
}
export function loadLocalTeamSnapshot(): LocalTeamSnapshot {
  const desktop = desktopProfile()
  if (desktop) return desktop
  if (typeof window !== 'undefined') {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as LocalTeamSnapshot
        if (Array.isArray(parsed.teams) && parsed.teams.length > 0) {
          if (Array.isArray(parsed.squads)) return parsed
          let seq = parsed.nextId || 200
          const migrated = parsed.teams.map(t => buildStarterSquad(
            t.id,
            parsed.actors.filter(a => a.teamId === t.id),
            parsed.workflows.filter(w => w.teamId === t.id),
            ++seq,
          ))
          return writeLocal({ ...parsed, nextId: seq + 1, squads: migrated })
        }
      } catch {
        // Re-seed if local cache is invalid.
      }
    }
  }
  return writeLocal(initialLocalTeam())
}
export function initialLocalTeam(): LocalTeamSnapshot {
  let seq = 100
  const nextId = () => ++seq
  const teamId = 1
  const bots = buildStarterBots(teamId, nextId)
  const owner: TeamActor = {
    id: nextId(),
    teamId,
    kind: 'human',
    userId: 'local-owner',
    displayName: t('我（本地管理员）'),
    role: 'owner',
    enabled: true,
  }
  const actors = [owner, ...bots]
  const workflows = [buildStarterWorkflow(teamId, bots, nextId())]
  const squads = [buildStarterSquad(teamId, actors, workflows, nextId())]
  return {
    nextId: seq + 1,
    activeTeamId: teamId,
    teams: [{ id: teamId, name: t('个人研发空间'), issuePrefix: 'RM', role: 'owner', source: 'local' }],
    actors,
    squads,
    invites: [],
    workflows,
  }
}

// The roster is shared; only this browsing context owns the active selection.
// The legacy activeTeamId is a first-load fallback, never a mutation result.
export function selectLocalTeam(teamId?: number, snap = loadLocalTeamSnapshot()) {
  if (snap.profile) return sliceLocalSnapshot(snap, teamId ?? snap.activeTeamId)
  const selection = SELECTION_KEY
  const session = typeof window === 'undefined' ? undefined : window.sessionStorage
  const desktop = session && isMyGo() ? window.localStorage : undefined
  const remembered = Number(session?.getItem(selection) ?? desktop?.getItem(selection))
  const preferred = teamId ?? (remembered || snap.activeTeamId)
  const state = sliceLocalSnapshot(snap, preferred)
  session?.setItem(selection, String(state.activeTeamId))
  desktop?.setItem(selection, String(state.activeTeamId))
  return state
}
export function createLocalTeam(name: string, prefix: string): { snap: LocalTeamSnapshot, teamId: number } {
  const snap = loadLocalTeamSnapshot()
  let seq = snap.nextId
  const nextId = () => ++seq
  // Numeric UI handles stay JS-safe. Only the separately registered UUID opens a database.
  const teamId = isMyGo() ? Number.parseInt(crypto.randomUUID().replaceAll('-', '').slice(0, 13), 16) : nextId()
  if (teamId < 2 || snap.teams.some(t => t.id === teamId)) throw new Error(t('工作区编号冲突，请重试'))
  const bots = buildStarterBots(teamId, nextId)
  const owner: TeamActor = {
    id: nextId(), teamId, kind: 'human', userId: 'local-owner', displayName: t('我（管理员）'), role: 'owner', enabled: true,
  }
  const teamActors = [owner, ...bots]
  const starterWorkflow = buildStarterWorkflow(teamId, bots, nextId())
  const starterSquad = buildStarterSquad(teamId, teamActors, [starterWorkflow], nextId())
  const next = writeLocal({
    ...snap,
    nextId: seq + 1,
    teams: [...snap.teams, { id: teamId, name, issuePrefix: prefix, role: 'owner', source: 'local' }],
    actors: [...snap.actors, ...teamActors],
    squads: [...snap.squads, starterSquad],
    invites: snap.invites,
    workflows: [...snap.workflows, starterWorkflow],
  })
  return { snap: next, teamId }
}
export function addLocalMember(teamId: number, displayName: string, email: string, targetSquadIds: number[] = []): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  const actorId = Math.max(snap.nextId, ...snap.actors.map(a => a.id + 1), ...snap.squads.map(s => s.id + 1))
  const targetSet = new Set(targetSquadIds)
  if (targetSquadIds.some(id => !snap.squads.some(s => s.teamId===teamId && s.id===id))) throw new Error(t('小队不存在'))
  return writeLocal({
    ...snap,
    nextId: actorId + 1,
    actors: [...snap.actors, {
      id: actorId, teamId, kind: 'human', displayName, email, role: 'member', enabled: true,
    }],
    squads: targetSet.size > 0
      ? snap.squads.map(s => s.teamId === teamId && targetSet.has(s.id) && !s.actorIds.includes(actorId)
        ? { ...s, actorIds: [...s.actorIds, actorId] }
        : s)
      : snap.squads,
  })
}
export function updateLocalMemberRole(actorId: number, role: 'admin' | 'member'): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  return writeLocal({
    ...snap,
    actors: snap.actors.map(a => a.id === actorId ? { ...a, role } : a),
  })
}
export function createLocalInvite(teamId: number, token: string, role: 'admin' | 'member',
  expiresAt: string, targetActorId?: number, targetSquadIds?: number[]): { snap: LocalTeamSnapshot, invite: TeamInvite } {
  const snap = loadLocalTeamSnapshot()
  const targetName = snap.actors.find(a => a.id === targetActorId)?.displayName
  const invite: TeamInvite = { id: snap.nextId, teamId, token, role, targetActorId, targetName, targetSquadIds, expiresAt }
  const next = writeLocal({ ...snap, nextId: snap.nextId + 1, invites: [invite, ...snap.invites] })
  return { snap: next, invite }
}

export function saveLocalBot(input: SaveBotInput) {
  const snap = loadLocalTeamSnapshot()
  const cleanName = input.displayName.trim()
  const prompt = input.botPrompt.trim() || BOT_ROLE_PRESETS[input.botRole].defaultPrompt
  const botConfig = normalizeBotConfig(input.botConfig)
  const payload = { ...input, displayName: cleanName, botPrompt: prompt, botConfig }
  const actors = input.id
    ? snap.actors.map(a => a.id === input.id ? { ...a, ...payload, id: input.id } : a)
    : [...snap.actors, { ...payload, id: snap.nextId, kind: 'bot' as const }]
  return { snap: writeLocal({ ...snap, nextId: input.id ? snap.nextId : snap.nextId + 1, actors }), id: input.id ?? snap.nextId }
}

export function toggleLocalBot(actorId: number, enabled: boolean): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  return writeLocal({
    ...snap,
    actors: snap.actors.map(a => a.id === actorId ? { ...a, enabled } : a),
  })
}

export function removeLocalActor(actorId: number): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  return writeLocal({
    ...snap,
    actors: snap.actors.filter(a => a.id !== actorId),
    squads: snap.squads.map(s => ({ ...s, actorIds: s.actorIds.filter(id => id !== actorId) })),
    invites: snap.invites.filter(inv => inv.targetActorId !== actorId),
    workflows: snap.workflows.map(wf => ({
      ...wf,
      nodes: wf.nodes.map(node => node.data.botActorId === actorId
        ? { ...node, data: { ...node.data, botActorId: undefined } }
        : node),
    })),
  })
}

export function saveLocalSquad(input: SaveSquadInput): { snap: LocalTeamSnapshot, squad: TeamSquad } {
  const snap = loadLocalTeamSnapshot()
  const cleanName = input.name.trim()
  const issuePrefix = sanitizeIssuePrefix(input.issuePrefix)
  const actorIds = [...new Set(input.actorIds)]
  if (actorIds.some(id => !snap.actors.some(a => a.teamId === input.teamId && a.id === id))) throw new Error(t('成员不属于该空间'))
  if (input.id) {
    if (!snap.squads.some(s => s.id === input.id && s.teamId === input.teamId)) throw new Error(t('小队不属于该空间'))
    let updated: TeamSquad | undefined
    const squads = snap.squads.map(s => {
      if (s.id !== input.id) return s
      updated = { ...s, ...input, name: cleanName, issuePrefix, description: input.description.trim(), actorIds }
      return updated
    })
    const next = writeLocal({ ...snap, squads })
    return { snap: next, squad: updated! }
  }
  const id = Math.max(snap.nextId, ...snap.squads.map(s => s.id + 1), ...snap.actors.map(a => a.id + 1))
  const squad: TeamSquad = { ...input, id, name: cleanName, issuePrefix, description: input.description.trim(), actorIds }
  const next = writeLocal({ ...snap, nextId: id + 1, squads: [...snap.squads, squad] })
  return { snap: next, squad }
}

export function toggleLocalSquadActor(squadId: number, actorId: number, add?: boolean): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  return writeLocal({
    ...snap,
    squads: snap.squads.map(s => {
      if (s.id !== squadId) return s
      const exists = s.actorIds.includes(actorId)
      const next = add ?? !exists
      if (next === exists) return s
      return { ...s, actorIds: next ? [...s.actorIds, actorId] : s.actorIds.filter(id => id !== actorId) }
    }),
  })
}

export function removeLocalSquad(squadId: number): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  return writeLocal({ ...snap, squads: snap.squads.filter(s => s.id !== squadId) })
}

export function sliceLocalSnapshot(snap: LocalTeamSnapshot, teamId: number) {
  const active = snap.teams.some(t => t.id === teamId) ? teamId : snap.teams[0].id
  snap = visibleRoster(snap, active)
  return {
    initialized: true,
    teams: snap.teams,
    activeTeamId: active,
    actors: snap.actors.filter(a => a.teamId === active),
    squads: snap.squads.filter(s => s.teamId === active),
    workflows: snap.workflows.filter(w => w.teamId === active),
    invites: snap.invites.filter(i => i.teamId === active),
    error: '',
  }
}

export function createInviteToken(): string {
  const bytes = new Uint8Array(12)
  if (typeof crypto !== 'undefined') crypto.getRandomValues(bytes)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export function saveLocalWorkflow(workflow: TeamWorkflow): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  // A new draft arrives with id 0 and is inserted on its first save.
  if (snap.workflows.some(w => w.id === workflow.id)) {
    return writeLocal({ ...snap, workflows: snap.workflows.map(w => w.id === workflow.id ? workflow : w) })
  }
  const nextId = Math.max(snap.nextId, ...snap.workflows.map(w => w.id + 1), ...snap.actors.map(a => a.id + 1))
  return writeLocal({ ...snap, nextId: nextId + 1, workflows: [...snap.workflows, { ...workflow, id: nextId }] })
}

export function setLocalDefaultWorkflow(id: number): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  const target = snap.workflows.find(w => w.id === id)
  if (!target) return snap
  return writeLocal({ ...snap, workflows: snap.workflows.map(w => w.teamId === target.teamId ? { ...w, isDefault: w.id === id } : w) })
}
export function deleteLocalWorkflow(id: number): LocalTeamSnapshot {
  const snap = loadLocalTeamSnapshot()
  const target = snap.workflows.find(w => w.id === id)
  if (!target || target.isDefault) return snap
  return writeLocal({ ...snap, workflows: snap.workflows.filter(w => w.id !== id),
    squads: snap.squads.map(s => s.defaultWorkflowId === id ? { ...s, defaultWorkflowId: undefined } : s) })
}

export function createLocalWorkflow(teamId: number, name: string, description: string): {
  snap: LocalTeamSnapshot, workflow: TeamWorkflow,
} {
  const snap = loadLocalTeamSnapshot()
  const bots = snap.actors.filter(a => a.teamId === teamId && a.kind === 'bot')
  const nextId = Math.max(snap.nextId, ...snap.workflows.map(w => w.id + 1), ...snap.actors.map(a => a.id + 1))
  const starter = buildStarterWorkflow(teamId, bots, nextId)
  const workflow: TeamWorkflow = { ...starter, name, description, isDefault: false }
  const next = writeLocal({ ...snap, nextId: nextId + 1, workflows: [...snap.workflows, workflow] })
  return { snap: next, workflow }
}
