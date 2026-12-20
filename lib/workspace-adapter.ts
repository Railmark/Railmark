'use client'

import { t } from './i18n'
import { comments, postComment } from './discussion/repository'
import { generation, ensureCurrent } from './cloud/scope'
import { cloudPlan } from './cloud/workspace-loader'
import { desktopRead, desktopPlan, desktopPatch, reloadDesktop } from './planning/desktop'
import { locked, webPlan } from './planning/web'
import type { Command } from './planning/types'
import { isDesktopRuntime } from './cloud/runtime'
import { useTeamStore } from './cloud/team-store'
import {
  addWebNote, createWebProject, loadWebLogs, removeWebProject, reorderWebProjects, saveWebProjectSettings,
} from './cloud/web-project-log-store'
import {
  deleteWebRequirement, deleteWebVersion, loadWebWorkspace, moveWebRequirementState, pinWebVersion,
  quickCreateWebSubIssue, reorderWebVersions, saveWebRequirement, saveWebVersion, selectWebVersion,
  setWebProjectGrouping, setWebVersionSortMode, updateWebDeliveryField, updateWebRequirementMeta,
  updateWebRequirementState, updateWebVersionHealth,
} from './cloud/web-workspace-store'
import { updateWebPrefs } from './cloud/workspace-mapper'
import {
  addCloudNote, createCloudProject, loadCloudLogs, removeCloudProject, reorderCloudProjects, saveCloudProjectSettings,
  type CreateCloudProjectInput,
} from './cloud/workspace-project-repository'
import {
  deleteCloudRequirement, deleteCloudVersion, loadCloudWorkspace, moveCloudRequirementState, pinCloudVersion,
  quickCreateCloudSubIssue, reorderCloudVersions, saveCloudRequirement, saveCloudVersion,
  updateCloudDeliveryField, updateCloudRequirementMeta, updateCloudRequirementState, updateCloudVersionHealth,
} from './cloud/workspace-repository'
import { Desk } from './mygo'
import type { Delivery, LogEntry, SaveRequirementInput, Version, VersionPlacement, Workspace } from './mygo'
import { Tracker } from './mygo-tracker'
import type { ProjectSettingsInput, RequirementMetaInput } from './mygo-tracker'

function activeCloudTeamId(): number | null {
  const { user, teams, activeTeamId } = useTeamStore.getState()
  if (!user) return null
  const team = teams.find(t => t.id === activeTeamId)
  return team?.source === 'cloud' ? team.id : null
}

export function isCloudWorkspaceActive(): boolean {
  return activeCloudTeamId() !== null
}

export function isLocalGitAvailable(): boolean {
  const {teams,activeTeamId}=useTeamStore.getState()
  return isDesktopRuntime() && !teams.some(t=>t.id===activeTeamId && t.source==='cloud')
}

export function hasBoundLocalGit(targets?: Array<{ directoryId?: number, id?: number }>): boolean {
  if (isLocalGitAvailable()) return true
  if (!isDesktopRuntime() || !targets?.length) return false
  return targets.some(item => (item.directoryId ?? item.id ?? 0) > 0)
}

function resolveActorIdByName(name: string): number | null {
  const clean = name.trim()
  if (!clean) return null
  const { actors, activeTeamId } = useTeamStore.getState()
  const matches = actors.filter(a => a.teamId === activeTeamId && a.displayName === clean)
  return matches.length === 1 ? matches[0].id : null
}

function resolveCurrentUserActorId(): number | null {
  const { user, actors, activeTeamId } = useTeamStore.getState()
  if (!user) return null
  return actors.find(a => a.teamId === activeTeamId && a.userId === user.id)?.id ?? null
}

function resolveMode(): { mode: 'cloud', teamId: number } | { mode: 'desktop' } | { mode: 'web' } {
  const cloudId = activeCloudTeamId()
  if (cloudId !== null) return { mode: 'cloud', teamId: cloudId }
  if (isDesktopRuntime()) return { mode: 'desktop' }
  return { mode: 'web' }
}

export const WorkspaceAdapter = {
  comments, postComment,
  async plan(command: Command, expectedRevision: number, key: string = crypto.randomUUID()): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'desktop') return desktopPlan(command, expectedRevision, key)
    if (ctx.mode === 'cloud') return cloudPlan(ctx.teamId,command,expectedRevision,key)
    return webPlan(command, expectedRevision, key)
  },
  async loadWorkspace(): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return loadCloudWorkspace(ctx.teamId)
    if (ctx.mode === 'desktop') return desktopRead()
    return loadWebWorkspace()
  },

  async selectVersion(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ lastVersionId: id }); return }
    if (ctx.mode === 'desktop') { await Desk.selectVersion(id); return }
    return locked(() => selectWebVersion(id))
  },

  async setProjectGrouping(enabled: boolean): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ projectGrouping: enabled }); return }
    if (ctx.mode === 'desktop') { await Desk.setProjectGrouping(enabled); return }
    return locked(() => setWebProjectGrouping(enabled))
  },

  async setVersionSortMode(mode: string): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ versionSortMode: mode }); return }
    if (ctx.mode === 'desktop') { await Desk.setVersionSortMode(mode); return }
    return locked(() => setWebVersionSortMode(mode))
  },

  async saveVersion(input: Version): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return saveCloudVersion(ctx.teamId, input)
    if (ctx.mode === 'desktop') return Desk.saveVersion(input)
    return locked(() => saveWebVersion(input))
  },

  async reorderVersions(placements: VersionPlacement[], expected?:number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return reorderCloudVersions(ctx.teamId, placements, expected)
    if (ctx.mode === 'desktop') {
      if (expected === undefined) throw new Error(t('请先核对版本列表'))
      return desktopPlan({kind:'order',placements},expected,crypto.randomUUID())
    }
    return locked(() => reorderWebVersions(placements,expected))
  },

  async pinVersion(id: number, pinned: boolean): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return pinCloudVersion(ctx.teamId, id, pinned)
    if (ctx.mode === 'desktop') return reloadDesktop(Desk.pinVersion(id, pinned))
    return locked(() => pinWebVersion(id, pinned))
  },

  async updateVersionHealth(id: number, health: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudVersionHealth(ctx.teamId, id, health)
    if (ctx.mode === 'desktop') return reloadDesktop(Tracker.updateVersionHealth(id, health))
    return locked(() => updateWebVersionHealth(id, health))
  },

  async deleteVersion(version: Version, requirementCount: number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return deleteCloudVersion(ctx.teamId, version)
    if (ctx.mode === 'desktop') return reloadDesktop(Desk.deleteVersion(version.id, version.name, requirementCount))
    return locked(() => deleteWebVersion(version.id))
  },

  async saveRequirement(input: SaveRequirementInput): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return saveCloudRequirement(ctx.teamId, input, input.assigneeActorId ?? resolveActorIdByName(input.assignee))
    if (ctx.mode === 'desktop') {
      const token = generation()
      await desktopRead()
      ensureCurrent(token)
      return Desk.saveRequirement(input)
    }
    return locked(() => saveWebRequirement(input))
  },

  async updateRequirementState(id: number, state: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudRequirementState(ctx.teamId, id, state)
    if (ctx.mode === 'desktop') return reloadDesktop(Desk.updateRequirementState(id, state))
    return locked(() => updateWebRequirementState(id, state))
  },

  async moveRequirementState(id: number, state: string, sortOrder: number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return moveCloudRequirementState(ctx.teamId, id, state, sortOrder)
    if (ctx.mode === 'desktop') return reloadDesktop(Tracker.moveRequirementState(id, state, sortOrder))
    return locked(() => moveWebRequirementState(id, state, sortOrder))
  },

  async updateRequirementMeta(id: number, input: RequirementMetaInput): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudRequirementMeta(ctx.teamId, id, input, input.assigneeActorId ?? resolveActorIdByName(input.assignee))
    if (ctx.mode === 'desktop') return desktopPatch(id, input)
    return locked(() => updateWebRequirementMeta(id, input))
  },

  async quickCreateSubIssue(parentId: number, title: string, priority: string, assignee: string, actorId?: number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') {
      return quickCreateCloudSubIssue(ctx.teamId, parentId, title, priority, assignee, actorId ?? resolveActorIdByName(assignee))
    }
    if (ctx.mode === 'desktop') return desktopPatch(parentId, {title,priority,assignee,assigneeActorId:actorId}, true)
    return locked(() => quickCreateWebSubIssue(parentId, title, priority, assignee, actorId))
  },

  async deleteRequirement(id: number, logCount: number, deliveryCount: number, revision?:number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await deleteCloudRequirement(ctx.teamId, id,logCount,deliveryCount,revision); return }
    if (ctx.mode === 'desktop') { await Tracker.deleteRequirement(id, logCount, deliveryCount); return }
    await locked(() => deleteWebRequirement(id,logCount,deliveryCount,revision))
  },

  async updateDeliveryField(id: number, delivery: Delivery, field: 'state' | 'branch', value: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudDeliveryField(ctx.teamId, id, delivery.projectId, delivery.group, field, value)
    if (ctx.mode === 'desktop') return reloadDesktop(Desk.updateDeliveryField(id, delivery.directoryId, delivery.group, field, value))
    return locked(() => updateWebDeliveryField(id, delivery.projectId, delivery.directoryId, delivery.group, field, value))
  },

  async createProject(input: CreateCloudProjectInput): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return createCloudProject(ctx.teamId, input)
    if (ctx.mode === 'desktop') throw new Error(t('桌面本地模式请使用「导入目录」创建项目'))
    return locked(() => createWebProject(input))
  },

  async saveProjectSettings(id: number, input: ProjectSettingsInput): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await saveCloudProjectSettings(ctx.teamId, id, input); return }
    if (ctx.mode === 'desktop') { await Tracker.saveProjectSettings(id, input); return }
    return locked(() => saveWebProjectSettings(id, input))
  },

  async reorderProjects(ids: number[]): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await reorderCloudProjects(ctx.teamId, ids); return }
    if (ctx.mode === 'desktop') { await Tracker.reorderProjects(ids); return }
    await locked(() => reorderWebProjects(ids))
  },

  async removeProject(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await removeCloudProject(ctx.teamId, id); return }
    if (ctx.mode === 'desktop') { await Tracker.removeProject(id); return }
    await locked(() => removeWebProject(id))
  },

  async removeDirectory(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'desktop') { await Tracker.removeDirectory(id); return }
    throw new Error(t('网页或云端模式下请直接移除项目'))
  },

  async loadLogs(requirementId: number): Promise<LogEntry[]> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return loadCloudLogs(ctx.teamId, requirementId)
    if (ctx.mode === 'desktop') return Desk.logs(requirementId)
    return loadWebLogs(requirementId)
  },

  async addNote(requirementId: number, text: string): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await addCloudNote(ctx.teamId, requirementId, text, resolveCurrentUserActorId()); return }
    if (ctx.mode === 'desktop') { await Desk.addNote(requirementId, text); return }
    return locked(() => addWebNote(requirementId, text))
  },
} as const
