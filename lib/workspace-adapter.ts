'use client'

import { isDesktopRuntime } from './cloud/runtime'
import { useTeamStore } from './cloud/team-store'
import {
  addWebNote, createWebProject, deleteWebRequirement, deleteWebVersion, loadWebLogs, loadWebWorkspace,
  moveWebRequirementState, pinWebVersion, quickCreateWebSubIssue, removeWebProject,
  reorderWebProjects, reorderWebVersions, saveWebProjectSettings, saveWebRequirement, saveWebVersion,
  selectWebVersion, setWebProjectGrouping, setWebVersionSortMode,
  updateWebDeliveryField, updateWebRequirementMeta, updateWebRequirementState, updateWebVersionHealth,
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
  return isDesktopRuntime() && !isCloudWorkspaceActive()
}

function resolveActorIdByName(name: string): number | null {
  const clean = name.trim()
  if (!clean) return null
  const { actors, activeTeamId } = useTeamStore.getState()
  return actors.find(a => a.teamId === activeTeamId && a.displayName === clean)?.id ?? null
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
  async loadWorkspace(): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return loadCloudWorkspace(ctx.teamId)
    if (ctx.mode === 'desktop') return Desk.workspace()
    return loadWebWorkspace()
  },

  async selectVersion(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ lastVersionId: id }); return }
    if (ctx.mode === 'desktop') { await Desk.selectVersion(id); return }
    selectWebVersion(id)
  },

  async setProjectGrouping(enabled: boolean): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ projectGrouping: enabled }); return }
    if (ctx.mode === 'desktop') { await Desk.setProjectGrouping(enabled); return }
    setWebProjectGrouping(enabled)
  },

  async setVersionSortMode(mode: string): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { updateWebPrefs({ versionSortMode: mode }); return }
    if (ctx.mode === 'desktop') { await Desk.setVersionSortMode(mode); return }
    setWebVersionSortMode(mode)
  },

  async saveVersion(input: Version): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return saveCloudVersion(ctx.teamId, input)
    if (ctx.mode === 'desktop') return Desk.saveVersion(input)
    return saveWebVersion(input)
  },

  async reorderVersions(placements: VersionPlacement[]): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return reorderCloudVersions(ctx.teamId, placements)
    if (ctx.mode === 'desktop') return Desk.reorderVersions(placements)
    return reorderWebVersions(placements)
  },

  async pinVersion(id: number, pinned: boolean): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return pinCloudVersion(ctx.teamId, id, pinned)
    if (ctx.mode === 'desktop') return Desk.pinVersion(id, pinned)
    return pinWebVersion(id, pinned)
  },

  async updateVersionHealth(id: number, health: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudVersionHealth(ctx.teamId, id, health)
    if (ctx.mode === 'desktop') return Tracker.updateVersionHealth(id, health)
    return updateWebVersionHealth(id, health)
  },

  async deleteVersion(version: Version, requirementCount: number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return deleteCloudVersion(ctx.teamId, version.id)
    if (ctx.mode === 'desktop') return Desk.deleteVersion(version.id, version.name, requirementCount)
    return deleteWebVersion(version.id)
  },

  async saveRequirement(input: SaveRequirementInput): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return saveCloudRequirement(ctx.teamId, input, resolveActorIdByName(input.assignee))
    if (ctx.mode === 'desktop') return Desk.saveRequirement(input)
    return saveWebRequirement(input)
  },

  async updateRequirementState(id: number, state: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudRequirementState(ctx.teamId, id, state)
    if (ctx.mode === 'desktop') return Desk.updateRequirementState(id, state)
    return updateWebRequirementState(id, state)
  },

  async moveRequirementState(id: number, state: string, sortOrder: number): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return moveCloudRequirementState(ctx.teamId, id, state, sortOrder)
    if (ctx.mode === 'desktop') return Tracker.moveRequirementState(id, state, sortOrder)
    return moveWebRequirementState(id, state, sortOrder)
  },

  async updateRequirementMeta(id: number, input: RequirementMetaInput): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudRequirementMeta(ctx.teamId, id, input, resolveActorIdByName(input.assignee))
    if (ctx.mode === 'desktop') return Tracker.updateRequirementMeta(id, input)
    return updateWebRequirementMeta(id, input)
  },

  async quickCreateSubIssue(parentId: number, title: string, priority: string, assignee: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') {
      return quickCreateCloudSubIssue(ctx.teamId, parentId, title, priority, assignee, resolveActorIdByName(assignee))
    }
    if (ctx.mode === 'desktop') return Tracker.quickCreateSubIssue(parentId, title, priority, assignee)
    return quickCreateWebSubIssue(parentId, title, priority, assignee)
  },

  async deleteRequirement(id: number, logCount: number, deliveryCount: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await deleteCloudRequirement(ctx.teamId, id); return }
    if (ctx.mode === 'desktop') { await Tracker.deleteRequirement(id, logCount, deliveryCount); return }
    deleteWebRequirement(id)
  },

  async updateDeliveryField(id: number, delivery: Delivery, field: 'state' | 'branch', value: string): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return updateCloudDeliveryField(ctx.teamId, id, delivery.projectId, delivery.group, field, value)
    if (ctx.mode === 'desktop') return Desk.updateDeliveryField(id, delivery.directoryId, delivery.group, field, value)
    return updateWebDeliveryField(id, delivery.directoryId, delivery.group, field, value)
  },

  async createProject(input: CreateCloudProjectInput): Promise<number> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return createCloudProject(ctx.teamId, input)
    if (ctx.mode === 'desktop') throw new Error('桌面本地模式请使用「导入目录」创建项目')
    return createWebProject(input)
  },

  async saveProjectSettings(id: number, input: ProjectSettingsInput): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await saveCloudProjectSettings(ctx.teamId, id, input); return }
    if (ctx.mode === 'desktop') { await Tracker.saveProjectSettings(id, input); return }
    saveWebProjectSettings(id, input)
  },

  async reorderProjects(ids: number[]): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await reorderCloudProjects(ctx.teamId, ids); return }
    if (ctx.mode === 'desktop') { await Tracker.reorderProjects(ids); return }
    reorderWebProjects(ids)
  },

  async removeProject(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await removeCloudProject(ctx.teamId, id); return }
    if (ctx.mode === 'desktop') { await Tracker.removeProject(id); return }
    removeWebProject(id)
  },

  async removeDirectory(id: number): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'desktop') { await Tracker.removeDirectory(id); return }
    throw new Error('网页或云端模式下请直接移除项目')
  },

  async loadLogs(requirementId: number): Promise<LogEntry[]> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return loadCloudLogs(requirementId)
    if (ctx.mode === 'desktop') return Desk.logs(requirementId)
    return loadWebLogs(requirementId)
  },

  async addNote(requirementId: number, text: string): Promise<void> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') { await addCloudNote(ctx.teamId, requirementId, text, resolveCurrentUserActorId()); return }
    if (ctx.mode === 'desktop') { await Desk.addNote(requirementId, text); return }
    addWebNote(requirementId, text)
  },
} as const
