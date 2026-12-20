'use client'

import { t } from './i18n'
import { create } from 'zustand'
import type { Delivery, Requirement, SaveRequirementInput, Version, VersionPlacement, Workspace } from './mygo'
import type { RequirementMetaInput } from './mygo-tracker'
import type { GitRequest, TeamView, View } from './types'
import { useNoteDrafts } from './note-drafts'
import { readableError } from './utils'
import { WorkspaceAdapter } from './workspace-adapter'
import { applyWorkspaceWrite, persistVersion, waitPreferences } from './workspace-queue'
import { generation } from './cloud/scope'
import { useTeamStore } from './cloud/team-store'
import { syncCatalog } from './planning/catalog'
import { resetDeliveryGit } from './delivery-git'
import { useVersionLists } from '../components/workspace/version/version-list-state'
import type { Command } from './planning/types'

interface WorkspaceState {
  plan: (command: Command, expectedRevision: number, key?:string) => Promise<void>
  data: Workspace | null
  error: string
  versionId: number
  requirementId: number
  projectId: number
  newRequirementId: number
  activeDirection: string
  view: View
  lastTeamView: TeamView
  git?: GitRequest
  setGit: (request?: GitRequest) => void
  setProjectGrouping: (enabled: boolean) => Promise<void>
  setVersionSortMode: (mode: string) => Promise<void>
  saveVersion: (input: Version) => Promise<void>
  reorderVersions: (placements: VersionPlacement[], expected?:number) => Promise<void>
  reorderProjects: (ids: number[]) => Promise<void>
  pinVersion: (id: number, pinned: boolean) => Promise<void>
  reload: () => Promise<void>
  saveRequirementEdit: (id: number, changes: Partial<Omit<SaveRequirementInput, 'id'>>) => Promise<number>
  updateRequirementState: (id: number, state: string) => Promise<void>
  updateVersionHealth: (id: number, health: string) => Promise<void>
  quickCreateSubIssue: (parentId: number, title: string, priority?: string, assignee?: string, actorId?: number) => Promise<void>
  moveRequirementState: (id: number, state: string, sortOrder: number) => Promise<void>
  updateRequirementMeta: (id: number, input: RequirementMetaInput) => Promise<void>
  updateDeliveryField: (id: number, delivery: Delivery, field: 'state' | 'branch', value: string) => Promise<void>
  deleteVersion: (version: Version, requirementCount: number) => Promise<void>
  deleteRequirement: (requirement: Requirement, logCount: number) => Promise<void>
  removeProject: (id: number) => Promise<void>
  removeDirectory: (id: number) => Promise<void>
  openDashboard: () => void
  openDirection: (direction: string) => void
  openVersion: (id: number, newRequirementId?: number) => void
  openRequirement: (id: number, versionId: number) => void
  openProjects: () => void
  openProject: (id: number) => void
  openTeam: (section?: TeamView) => void
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  data: null, error: '',
  versionId: 0,
  requirementId: 0,
  projectId: 0,
  newRequirementId: 0,
  activeDirection: '',
  view: 'dashboard',
  lastTeamView: 'team-squads',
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
  async saveVersion(input) {
    await applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.saveVersion(input)
      guard()
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set({ data, error: '' })
    })
  },
  reorderVersions(placements, expected) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.reorderVersions(placements,expected)
      guard()
      set({ data, error: '' })
    })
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
  pinVersion(id, pinned) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.pinVersion(id, pinned)
      guard()
      set({ data, error: '' })
    })
  },
  reload() {
    if (!get().data && get().error) set({ error: '' })
    return applyWorkspaceWrite(async guard => {
      try {
        const data = await WorkspaceAdapter.loadWorkspace()
        guard()
        set(state => {
          const versionId = (!state.versionId && ['version', 'requirement'].includes(state.view)) || data.versions.some(v => v.id === state.versionId)
            ? state.versionId
            : data.lastVersionId || data.versions[0]?.id || 0
          const reqMissing = state.view === 'requirement' && !data.requirements.some(r => r.id === state.requirementId)
          const verMissing = state.view === 'version' && state.versionId && !data.versions.some(v => v.id === state.versionId)
          const projMissing = state.view === 'project' && !data.projects.some(p => p.id === state.projectId)
          if (reqMissing || verMissing) {
            return { data, versionId, view: 'dashboard', requirementId: 0, newRequirementId: 0, git: undefined, error: '' }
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
  },
  plan(command, expectedRevision,key) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.plan(command, expectedRevision,key)
      guard()
      set({ data, error: '' })
    })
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
  updateRequirementState(id, state) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.updateRequirementState(id, state)
      guard()
      set({ data })
    })
  },
  updateVersionHealth(id, health) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.updateVersionHealth(id, health)
      guard()
      set({ data })
    })
  },
  quickCreateSubIssue(parentId, title, priority = 'none', assignee = '', actorId) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.quickCreateSubIssue(parentId, title, priority, assignee, actorId)
      guard()
      set({ data })
    })
  },
  moveRequirementState(id, state, sortOrder) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.moveRequirementState(id, state, sortOrder)
      guard()
      set({ data })
    })
  },
  updateRequirementMeta(id, input) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.updateRequirementMeta(id, input)
      guard()
      set({ data })
    })
  },
  updateDeliveryField(id, delivery, field, value) {
    return applyWorkspaceWrite(async guard => {
      const data = await WorkspaceAdapter.updateDeliveryField(id, delivery, field, value)
      guard()
      set({ data })
    })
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
          data, error: '', versionId: fallback, requirementId: 0, newRequirementId: 0,
          ...(inVersion && { view: 'dashboard', git: undefined }),
        }
      })
    })
  },
  deleteRequirement(requirement, logCount) {
    return applyWorkspaceWrite(async guard => {
      await WorkspaceAdapter.deleteRequirement(requirement.id, logCount, requirement.projects.length,requirement.revision)
      guard()
      useNoteDrafts.getState().setNoteDraft(requirement.id, '')
      const data = await WorkspaceAdapter.loadWorkspace()
      guard()
      set(state => state.view === 'requirement' && state.requirementId === requirement.id
        ? { data, error: '', view: 'version', versionId: requirement.versionId, requirementId: 0, newRequirementId: 0, git: undefined }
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
          data,
          error: '',
          ...(projMissing && { view: 'projects', projectId: 0, git: undefined }),
          ...(state.git?.directoryId === id && { git: undefined }),
        }
      })
    })
  },
  openDashboard() { set({ view: 'dashboard', git: undefined }) },
  openDirection(direction) {
    set({ view: 'direction', activeDirection: direction, git: undefined })
  },
  openVersion(id, newRequirementId = 0) {
    set({ versionId: id, view: 'version', newRequirementId, git: undefined })
    persistVersion(id, error => set({ error }))
  },
  openRequirement(id, versionId) {
    set({ requirementId: id, versionId, newRequirementId: 0, view: 'requirement', git: undefined })
    persistVersion(versionId, error => set({ error }))
  },
  openProjects() { set({ view: 'projects', git: undefined }) },
  openProject(id) {
    set({ projectId: id, view: 'project', git: undefined })
  },
  openTeam(section) {
    const target = section ?? get().lastTeamView
    set({ view: target, lastTeamView: target, git: undefined })
  },
}))

let active = generation()
useTeamStore.subscribe(() => {
  if (active === generation()) return
  active = generation()
  resetDeliveryGit()
  useVersionLists.setState(useVersionLists.getInitialState())
  useWorkspace.setState(useWorkspace.getInitialState())
})

useWorkspace.subscribe(syncCatalog)
