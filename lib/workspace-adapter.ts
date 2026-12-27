'use client'

import { t } from './i18n'
import { comments, postComment } from './discussion/repository'
import { cloudPlan } from './cloud/workspace-loader'
import { desktopRead, desktopPlan, reloadDesktop } from './planning/desktop'
import { locked, webPlan } from './planning/web'
import type { Command } from './planning/types'
import {
  addWebNote, createWebProject, loadWebLogs, removeWebProject, reorderWebProjects, saveWebProjectSettings,
} from './cloud/web-project-log-store'
import {
  deleteWebRequirement, deleteWebVersion, loadWebWorkspace, moveWebRequirementState, pinWebVersion,
  quickCreateWebSubIssue, saveWebRequirement, saveWebVersion, selectWebVersion,
  setWebProjectGrouping, setWebVersionSortMode, updateWebDeliveryField,
  updateWebRequirementState, updateWebVersionHealth,
} from './cloud/web-workspace-store'
import { updateWebPrefs } from './cloud/workspace-mapper'
import {
  addCloudNote, createCloudProject, loadCloudLogs, removeCloudProject, reorderCloudProjects, saveCloudProjectSettings,
  type CreateCloudProjectInput,
} from './cloud/workspace-project-repository'
import {
  deleteCloudRequirement, deleteCloudVersion, loadCloudWorkspace, moveCloudRequirementState, pinCloudVersion,
  quickCreateCloudSubIssue, saveCloudRequirement, saveCloudVersion,
  updateCloudDeliveryField, updateCloudRequirementState, updateCloudVersionHealth,
} from './cloud/workspace-repository'
import { Desk } from './mygo'
import type { Delivery, Directory, LogEntry, SaveRequirementInput, Version, Workspace } from './mygo'
import type { VersionPlacement } from './version-order'
import { Tracker } from './mygo-tracker'
import type { ImportProjectInput, ProjectSettingsInput } from './mygo-tracker'
import {
  guardedWrite, hasBoundLocalGit, isCloudWorkspaceActive, isLocalGitAvailable,
  requireRevision, resolveActorIdByName, resolveCurrentUserActorId, resolveMode,
} from './workspace-guard'

export { hasBoundLocalGit, isCloudWorkspaceActive, isLocalGitAvailable }

export const WorkspaceAdapter = {
  comments, postComment,
  async plan(command: Command, expectedRevision: number, key: string = crypto.randomUUID()): Promise<Workspace> {
    return guardedWrite(ctx => {
      if (ctx.mode === 'desktop') return desktopPlan(command, expectedRevision, key)
      if (ctx.mode === 'cloud') return cloudPlan(ctx.teamId, command, expectedRevision, key)
      return webPlan(command, expectedRevision, key)
    })
  },
  async loadWorkspace(signal?: AbortSignal): Promise<Workspace> {
    const ctx = resolveMode()
    if (ctx.mode === 'cloud') return loadCloudWorkspace(ctx.teamId, signal)
    if (ctx.mode === 'desktop') return desktopRead(signal)
    return loadWebWorkspace()
  },

  async selectVersion(id: number): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { updateWebPrefs({ lastVersionId: id }); return }
      if (ctx.mode === 'desktop') { await Desk.selectVersion(ctx.teamId, id); return }
      await locked(() => selectWebVersion(id))
    })
  },

  async setProjectGrouping(enabled: boolean): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { updateWebPrefs({ projectGrouping: enabled }); return }
      if (ctx.mode === 'desktop') { await Desk.setProjectGrouping(ctx.teamId, enabled); return }
      await locked(() => setWebProjectGrouping(enabled))
    })
  },

  async setVersionSortMode(mode: string): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { updateWebPrefs({ versionSortMode: mode }); return }
      if (ctx.mode === 'desktop') { await Desk.setVersionSortMode(ctx.teamId, mode); return }
      await locked(() => setWebVersionSortMode(mode))
    })
  },

  /** `key` 用于云端 RPC 网络重试幂等（planning_ops）；桌面与纯 Web 路径无需跨网重试。 */
  async saveVersion(input: Version, expectedPlanningRevision?: number, key?: string): Promise<number> {
    if (input.id > 0 && expectedPlanningRevision !== undefined) {
      await WorkspaceAdapter.plan({ kind: 'version', version: input }, expectedPlanningRevision, key)
      return input.id
    }
    return guardedWrite(ctx => {
      if (input.id > 0) requireRevision(input.revision, t('版本修订冲突'))
      if (ctx.mode === 'cloud') return saveCloudVersion(ctx.teamId, input, key)
      if (ctx.mode === 'desktop') return Desk.saveVersion(ctx.teamId, input)
      return locked(() => saveWebVersion(input))
    })
  },

  async reorderVersions(placements: VersionPlacement[], expected: number, key?: string): Promise<Workspace> {
    if (typeof expected !== 'number') throw new Error(t('请先核对版本列表'))
    return WorkspaceAdapter.plan({ kind: 'order', placements }, expected, key)
  },

  async pinVersion(id: number, pinned: boolean, expectedRevision: number): Promise<Workspace> {
    const rev = requireRevision(expectedRevision, t('版本修订冲突'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return pinCloudVersion(ctx.teamId, id, pinned, rev)
      if (ctx.mode === 'desktop') return reloadDesktop(() => Desk.pinVersion(ctx.teamId, id, pinned, rev))
      return locked(() => pinWebVersion(id, pinned, rev))
    })
  },

  async updateVersionHealth(id: number, health: string, expectedRevision: number): Promise<Workspace> {
    const rev = requireRevision(expectedRevision, t('版本修订冲突'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return updateCloudVersionHealth(ctx.teamId, id, health, rev)
      if (ctx.mode === 'desktop') return reloadDesktop(() => Tracker.updateVersionHealth(ctx.teamId, id, health, rev))
      return locked(() => updateWebVersionHealth(id, health, rev))
    })
  },

  async deleteVersion(version: Version, requirementCount: number): Promise<Workspace> {
    const rev = requireRevision(version.revision, t('版本修订冲突'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return deleteCloudVersion(ctx.teamId, { ...version, revision: rev })
      if (ctx.mode === 'desktop') return reloadDesktop(() => Desk.deleteVersion(ctx.teamId, version.id, version.name, requirementCount, rev))
      return locked(() => deleteWebVersion({ ...version, revision: rev }))
    })
  },

  /** `key` 用于云端 RPC 网络重试幂等（planning_ops）；桌面与纯 Web 路径无需跨网重试。 */
  async saveRequirement(input: SaveRequirementInput, key?: string): Promise<number> {
    if (input.id > 0) requireRevision(input.revision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(async (ctx, guard) => {
      if (ctx.mode === 'cloud') return saveCloudRequirement(ctx.teamId, input, input.assigneeActorId ?? resolveActorIdByName(input.assignee), key)
      if (ctx.mode === 'desktop') {
        await desktopRead()
        guard()
        return Desk.saveRequirement(ctx.teamId, input)
      }
      return locked(() => saveWebRequirement(input))
    })
  },

  async updateRequirementState(id: number, state: string, expectedRevision: number): Promise<Workspace> {
    const rev = requireRevision(expectedRevision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return updateCloudRequirementState(ctx.teamId, id, state, rev)
      if (ctx.mode === 'desktop') return reloadDesktop(() => Desk.updateRequirementState(ctx.teamId, id, state, rev))
      return locked(() => updateWebRequirementState(id, state, rev))
    })
  },

  async moveRequirementState(id: number, state: string, sortOrder: number, expectedRevision: number): Promise<Workspace> {
    const rev = requireRevision(expectedRevision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return moveCloudRequirementState(ctx.teamId, id, state, sortOrder, rev)
      if (ctx.mode === 'desktop') return reloadDesktop(() => Tracker.moveRequirementState(ctx.teamId, id, state, sortOrder, rev))
      return locked(() => moveWebRequirementState(id, state, sortOrder, rev))
    })
  },

  async quickCreateSubIssue(
    parentId: number, title: string, priority: string, assignee: string, actorId: number | undefined, parentRevision: number,
  ): Promise<Workspace> {
    const rev = requireRevision(parentRevision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(async (ctx, guard) => {
      const resolvedActor = actorId ?? resolveActorIdByName(assignee)
      if (ctx.mode === 'cloud') return quickCreateCloudSubIssue(ctx.teamId, parentId, title, priority, assignee, resolvedActor, rev)
      if (ctx.mode === 'desktop') {
        await desktopRead()
        guard()
        return reloadDesktop(() => Tracker.quickCreateSubIssue(ctx.teamId, parentId, title, priority, assignee, resolvedActor ?? 0, rev))
      }
      return locked(() => quickCreateWebSubIssue(parentId, title, priority, assignee, actorId, rev))
    })
  },

  async deleteRequirement(id: number, logCount: number, deliveryCount: number, revision: number): Promise<void> {
    const rev = requireRevision(revision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { await deleteCloudRequirement(ctx.teamId, id, logCount, deliveryCount, rev); return }
      if (ctx.mode === 'desktop') { await Tracker.deleteRequirement(ctx.teamId, id, logCount, deliveryCount, rev); return }
      await locked(() => deleteWebRequirement(id, logCount, deliveryCount, rev))
    })
  },

  async updateDeliveryField(id: number, delivery: Delivery, field: 'state' | 'branch', value: string, expectedRevision: number): Promise<Workspace> {
    const rev = requireRevision(expectedRevision, t('需求修订冲突，请刷新后核对更改'))
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return updateCloudDeliveryField(ctx.teamId, id, delivery.projectId, delivery.group, field, value, rev)
      if (ctx.mode === 'desktop') return reloadDesktop(() => Desk.updateDeliveryField(ctx.teamId, id, delivery.directoryId, delivery.group, field, value, rev))
      return locked(() => updateWebDeliveryField(id, delivery.projectId, delivery.directoryId, delivery.group, field, value, rev))
    })
  },

  async createProject(input: CreateCloudProjectInput): Promise<number> {
    return guardedWrite(ctx => {
      if (ctx.mode === 'cloud') return createCloudProject(ctx.teamId, input)
      if (ctx.mode === 'desktop') throw new Error(t('桌面本地模式请使用「导入目录」创建项目'))
      return locked(() => createWebProject(input))
    })
  },

  async saveProjectSettings(id: number, input: ProjectSettingsInput): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { await saveCloudProjectSettings(ctx.teamId, id, input); return }
      if (ctx.mode === 'desktop') { await Tracker.saveProjectSettings(ctx.teamId, id, input); return }
      await locked(() => saveWebProjectSettings(id, input))
    })
  },

  async reorderProjects(ids: number[]): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { await reorderCloudProjects(ctx.teamId, ids); return }
      if (ctx.mode === 'desktop') { await Tracker.reorderProjects(ctx.teamId, ids); return }
      await locked(() => reorderWebProjects(ids))
    })
  },

  async removeProject(id: number): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { await removeCloudProject(ctx.teamId, id); return }
      if (ctx.mode === 'desktop') { await Tracker.removeProject(ctx.teamId, id); return }
      await locked(() => removeWebProject(id))
    })
  },

  async importProjectWithSettings(input: ImportProjectInput): Promise<Directory> {
    return guardedWrite(ctx => {
      if (ctx.mode === 'desktop') return Tracker.importProjectWithSettings(ctx.teamId, input)
      throw new Error(t('网页或云端模式下请使用「新建云端项目」'))
    })
  },

  async batchImportProjects(items: ImportProjectInput[]): Promise<Directory[]> {
    return guardedWrite(ctx => {
      if (ctx.mode === 'desktop') return Tracker.batchImportProjects(ctx.teamId, items)
      throw new Error(t('网页或云端模式下请使用「新建云端项目」'))
    })
  },

  async removeDirectory(id: number): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'desktop') { await Tracker.removeDirectory(ctx.teamId, id); return }
      throw new Error(t('网页或云端模式下请直接移除项目'))
    })
  },

  async loadLogs(requirementId: number): Promise<LogEntry[]> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') return loadCloudLogs(ctx.teamId, requirementId)
      if (ctx.mode === 'desktop') return Desk.logs(ctx.teamId, requirementId)
      return loadWebLogs(requirementId)
    })
  },

  async addNote(requirementId: number, text: string): Promise<void> {
    return guardedWrite(async ctx => {
      if (ctx.mode === 'cloud') { await addCloudNote(ctx.teamId, requirementId, text, resolveCurrentUserActorId()); return }
      if (ctx.mode === 'desktop') { await Desk.addNote(ctx.teamId, requirementId, text); return }
      await locked(() => addWebNote(requirementId, text))
    })
  },
} as const
