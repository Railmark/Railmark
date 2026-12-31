'use client'

import { t } from './i18n'
import { create } from 'zustand'
import type { Delivery, Requirement, SaveRequirementInput, Version, Workspace } from './mygo'
import type { VersionPlacement } from './version-order'
import type { GitRequest, MyWorkSection, TeamView, View } from './types'
import { useNoteDrafts } from './note-drafts'
import { readableError } from './utils'
import { WorkspaceAdapter } from './workspace-adapter'
import { applyWorkspaceWrite, persistVersion, waitPreferences } from './workspace-queue'
import { generation } from './cloud/scope'
import { startupRead } from './startup-read'
import { useTeamStore } from './cloud/team-store'
import { syncCatalog } from './planning/catalog'
import { resetDeliveryGit } from './delivery-git'
import { useVersionLists } from '../components/workspace/version/version-list-state'
import type { Command } from './planning/types'
import type { RequirementSource } from './requirement-source'

interface WorkspaceState {
  plan: (command: Command, expectedRevision: number, key?: string) => Promise<void>
  data: Workspace | null
  error: string
  versionId: number
  requirementId: number
  requirementSource?: RequirementSource
  projectId: number
  newRequirementId: number
  activeDirection: string
  view: View
  myWorkSection: MyWorkSection
  lastTeamView: TeamView
  git?: GitRequest
  setGit: (request?: GitRequest) => void
  setProjectGrouping: (enabled: boolean) => Promise<void>
  setVersionSortMode: (mode: string) => Promise<void>
  saveVersion: (input: Version, expectedPlanningRevision?: number) => Promise<void>
  reorderVersions: (placements: VersionPlacement[], expected?: number) => Promise<void>
  reorderProjects: (ids: number[]) => Promise<void>
  pinVersion: (id: number, pinned: boolean, expectedRevision?: number) => Promise<void>
  reload: () => Promise<void>
  saveRequirementEdit: (id: number, changes: Partial<Omit<SaveRequirementInput, 'id'>>) => Promise<number>
  updateRequirementState: (id: number, state: string, expectedRevision?: number) => Promise<void>
  updateVersionHealth: (id: number, health: string, expectedRevision?: number) => Promise<void>
  quickCreateSubIssue: (parentId: number, title: string, priority?: string, assignee?: string, actorId?: number, parentRevision?: number) => Promise<void>
  moveRequirementState: (id: number, state: string, sortOrder: number, expectedRevision?: number) => Promise<void>
  updateDeliveryField: (id: number, delivery: Delivery, field: 'state' | 'branch', value: string, expectedRevision?: number) => Promise<void>
  deleteVersion: (version: Version, requirementCount: number) => Promise<void>
  deleteRequirement: (requirement: Requirement, logCount: number) => Promise<void>
  removeProject: (id: number) => Promise<void>
  removeDirectory: (id: number) => Promise<void>
  openDashboard: () => void
  openCollab: () => void
  openInbox: () => void
  openMyWork: (section?: MyWorkSection) => void
  openDirection: (direction: string) => void
  openVersion: (id: number, newRequirementId?: number) => void
  openRequirement: (id: number, versionId: number, requirementSource?: RequirementSource) => void
  openProjects: () => void
  openProject: (id: number) => void
  openTeam: (section?: TeamView) => void
}

function writeAndSet(set: (partial: Partial<WorkspaceState>) => void, run: () => Promise<Workspace>, clearError = false) {
  return applyWorkspaceWrite(async guard => {
    const data = await run()
    guard()
    set(clearError ? { data, error: '' } : { data })
  })
}

let opening: { token: number, task: Promise<void> } | undefined

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  data: null, error: '', versionId: 0, requirementId: 0, requirementSource: undefined, projectId: 0, newRequirementId: 0,
  activeDirection: '', view: 'dashboard', myWorkSection: 'items', lastTeamView: 'team-squads',
  setGit: git => set({ git }),
  setProjectGrouping(projectGrouping) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.setProjectGrouping(projectGrouping)
      guard()
      const data = get().data
      if (data) set({ data: { ...data, projectGrouping } })
    })
  },
  setVersionSortMode(mode) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.setVersionSortMode(mode)
      guard()
      const data = get().data
      if (data) set({ data: { ...data, versionSortMode: mode }, error: '' })
    })
  },
  async saveVersion(input, expectedPlanningRevision) {
    await applyWorkspaceWrite(async guard => {
      const planningRev = input.id > 0 ? (expectedPlanningRevision ?? get().data?.planning?.revision) : undefined
      await WorkspaceAdapter.saveVersion(input, planningRev)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set({ data, error: '' })
    })
  },
  reorderVersions(placements, expected) {
    return writeAndSet(set, () => {
      const rev = expected ?? get().data?.planning?.revision
      if (rev === undefined) throw new Error(t('请先核对版本列表'))
      return WorkspaceAdapter.reorderVersions(placements, rev)
    }, true)
  },
  reorderProjects(ids) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.reorderProjects(ids)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set({ data, error: '' })
    })
  },
  pinVersion(id, pinned, expectedRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.pinVersion(
      id, pinned, expectedRevision ?? get().data?.versions.find(v => v.id === id)?.revision ?? 0,
    ), true)
  },
  reload() {
    const initial = !get().data
    const token = generation()
    if (initial && opening?.token === token) return opening.task
    if (initial && get().error) set({ error: '' })
    const read = applyWorkspaceWrite(async guard => {
      try {
        const data = initial ? await startupRead(signal => WorkspaceAdapter.loadWorkspace(signal)) : await WorkspaceAdapter.loadWorkspace()
        guard()
        set(state => {
          const versionId = (!state.versionId && ['version', 'requirement'].includes(state.view)) || data.versions.some(v => v.id === state.versionId)
            ? state.versionId
            : data.lastVersionId || data.versions[0]?.id || 0
          const reqMissing = state.view === 'requirement' && !data.requirements.some(r => r.id === state.requirementId)
          const verMissing = state.view === 'version' && state.versionId && !data.versions.some(v => v.id === state.versionId)
          const projMissing = state.view === 'project' && !data.projects.some(p => p.id === state.projectId)
          if (reqMissing || verMissing) {
            return { data, versionId, view: 'dashboard', requirementId: 0, requirementSource: undefined, newRequirementId: 0, git: undefined, error: '' }
          }
          if (projMissing) {
            return { data, versionId, view: 'projects', projectId: 0, git: undefined, error: '' }
          }
          return { data, versionId, error: '' }
        })
      } catch (error) {
        guard()
        set({ error: readableError(error) })
        throw error
      }
    })
    if (!initial) return read
    const task = read.finally(() => { if (opening?.task === task) opening = undefined })
    opening = { token, task }
    return task
  },
  plan(command, expectedRevision, key) {
    return writeAndSet(set, () => WorkspaceAdapter.plan(command, expectedRevision, key), true)
  },
  async saveRequirementEdit(id, changes) {
    await applyWorkspaceWrite(async guard => {
      const requirement = get().data?.requirements.find(item => item.id === id)
      if (!requirement) throw new Error(t('需求已不存在'))
      const input = { ...requirement, ...changes }
      await WorkspaceAdapter.saveRequirement(input)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      const state = get()
      if (state.view === 'requirement' && state.requirementId === input.id && state.versionId !== input.versionId) {
        set({ data, versionId: input.versionId, error: '' })
        persistVersion(input.versionId, error => set({ error }))
      } else {
        set({ data, error: '' })
      }
    })
    return id
  },
  updateRequirementState(id, state, expectedRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.updateRequirementState(
      id, state, expectedRevision ?? get().data?.requirements.find(r => r.id === id)?.revision ?? 0,
    ))
  },
  updateVersionHealth(id, health, expectedRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.updateVersionHealth(
      id, health, expectedRevision ?? get().data?.versions.find(v => v.id === id)?.revision ?? 0,
    ))
  },
  quickCreateSubIssue(parentId, title, priority = 'none', assignee = '', actorId, parentRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.quickCreateSubIssue(
      parentId, title, priority, assignee, actorId,
      parentRevision ?? get().data?.requirements.find(r => r.id === parentId)?.revision ?? 0,
    ))
  },
  moveRequirementState(id, state, sortOrder, expectedRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.moveRequirementState(
      id, state, sortOrder, expectedRevision ?? get().data?.requirements.find(r => r.id === id)?.revision ?? 0,
    ))
  },
  updateDeliveryField(id, delivery, field, value, expectedRevision) {
    return writeAndSet(set, () => WorkspaceAdapter.updateDeliveryField(
      id, delivery, field, value, expectedRevision ?? get().data?.requirements.find(r => r.id === id)?.revision ?? 0,
    ))
  },
  deleteVersion(version, requirementCount) {
    return applyWorkspaceWrite(async guard => {
      await waitPreferences()
      guard()
      const data = await WorkspaceAdapter.deleteVersion(version, requirementCount)
      guard()
      set(state => {
        if (state.versionId !== version.id) return { data, error: '' }
        const fallback = data.lastVersionId || data.versions[0]?.id || 0
        const inVersion = state.view === 'version' || state.view === 'requirement'
        return {
          data, error: '', versionId: fallback, requirementId: 0, requirementSource: undefined, newRequirementId: 0,
          ...(inVersion && { view: 'dashboard', git: undefined }),
        }
      })
    })
  },
  deleteRequirement(requirement, logCount) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.deleteRequirement(requirement.id, logCount, requirement.projects.length, requirement.revision ?? 0)
      guard()
      useNoteDrafts.getState().setNoteDraft(requirement.id, '')
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set(state => state.view === 'requirement' && state.requirementId === requirement.id
        ? { data, error: '', view: 'version', versionId: requirement.versionId, requirementId: 0, requirementSource: undefined, newRequirementId: 0, git: undefined }
        : { data, error: '' })
    })
  },
  removeProject(id) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.removeProject(id)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set(state => state.view === 'project' && state.projectId === id
        ? { data, error: '', view: 'projects', git: undefined } : { data, error: '' })
    })
  },
  removeDirectory(id) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.removeDirectory(id)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set(state => {
        const projMissing = state.view === 'project' && !data.projects.some(p => p.id === state.projectId)
        return {
          data, error: '',
          ...(projMissing && { view: 'projects', projectId: 0, git: undefined }),
          ...(state.git?.directoryId === id && { git: undefined }),
        }
      })
    })
  },
  openDashboard() { set({ requirementSource: undefined, view: 'dashboard', git: undefined }) },
  openCollab() { set({ requirementSource: undefined, view: 'collab', git: undefined }) },
  openInbox() { get().openMyWork('inbox') },
  openMyWork(myWorkSection = 'items') { set({ requirementSource: undefined, view: 'my-work', myWorkSection, git: undefined }) },
  openDirection(direction) { set({ requirementSource: undefined, view: 'direction', activeDirection: direction, git: undefined }) },
  openVersion(id, newRequirementId = 0) {
    set({ requirementSource: undefined, versionId: id, view: 'version', newRequirementId, git: undefined })
    persistVersion(id, error => set({ error }))
  },
  openRequirement(id, versionId, requirementSource) {
    set({ requirementId: id, versionId, requirementSource, newRequirementId: 0, view: 'requirement', git: undefined })
    persistVersion(versionId, error => set({ error }))
  },
  openProjects() { set({ requirementSource: undefined, view: 'projects', git: undefined }) },
  openProject(id) { set({ requirementSource: undefined, projectId: id, view: 'project', git: undefined }) },
  openTeam(section) {
    const target = section ?? get().lastTeamView
    set({ requirementSource: undefined, view: target, lastTeamView: target, git: undefined })
  },
}))

let active = generation()
useTeamStore.subscribe((_, previous) => {
  if (active === generation()) return
  active = generation()
  resetDeliveryGit()
  useVersionLists.setState(useVersionLists.getInitialState())
  // A destination chosen on the startup skeleton has no account-specific data.
  const { data, view, versionId } = useWorkspace.getState()
  const keepPool = !previous.initialized && !data && view === 'version' && !versionId
  const initial = useWorkspace.getInitialState()
  useWorkspace.setState(keepPool ? { ...initial, view } : initial, true)
})

useWorkspace.subscribe(syncCatalog)
