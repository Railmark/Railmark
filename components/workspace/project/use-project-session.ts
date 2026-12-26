import { appLocale, t } from '@/lib/i18n'
import { useMemo, useState } from 'react'
import type { Workspace } from '@/lib/mygo'
import { matchesProject, summarizeProjects, type ProjectFilter } from './project-summary'

export const projectViews = { get directory() { return t('项目目录') }, get git() { return t('Git 工作区') } }
export type ProjectView = keyof typeof projectViews

interface Selection {
  projectId?: number
  savedId?: number
  directoryId?: number
  versionId?: number
  view: ProjectView
  from: 'directory'
  reading: boolean
  query: string
  filter: ProjectFilter
}

const initial: Selection = { view: 'directory', from: 'directory', reading: false, query: '', filter: 'all' }

function normalizeView(view?: string): ProjectView {
  return view === 'git' ? 'git' : 'directory'
}

// Owned by the workspace session. Opening a requirement and returning restores the same cell or directory.
export function useProjectSession(data: Workspace | null) {
  const [state, set] = useState(initial)
  const stats = useMemo(() => summarizeProjects(data?.projects ?? [], data?.requirements ?? [], data?.versions ?? []),
    [data?.projects, data?.requirements, data?.versions])
  const visible = useMemo(() => data?.projects.filter(p => matchesProject(p, stats, state.filter, state.query)) ?? [],
    [data?.projects, stats, state.filter, state.query, appLocale])
  // A successful edit can remove the current project from its own search results.
  // Keep the detail (including Git) on that project until the next explicit selection.
  const retained = state.savedId && !visible.some(p => p.id === state.savedId)
    ? data?.projects.find(p => p.id === state.savedId) : undefined
  const project = retained ?? visible.find(p => p.id === state.projectId) ?? visible[0]
  const choices = retained ? [retained, ...visible] : visible
  const directoryId = project?.id === state.projectId ? state.directoryId : undefined

  function patch(next: Partial<Selection>) {
    set(prev => {
      const switched = 'projectId' in next && next.projectId !== prev.projectId
      const reset = 'query' in next || 'filter' in next || switched
      const view = 'view' in next ? normalizeView(next.view) : prev.view
      return {
        ...prev,
        savedId: reset ? undefined : prev.savedId,
        versionId: switched && !('versionId' in next) ? undefined : prev.versionId,
        ...next,
        view,
      }
    })
  }
  function retainSaved(id: number) {
    if (state.query.trim() || state.filter !== 'all') patch({ projectId: id, savedId: id })
  }
  function enter(projectId?: number) {
    set({ ...initial, projectId, reading: !!projectId })
  }
  function select(projectId: number, view: ProjectView, versionId?: number) {
    patch({
      projectId, view: normalizeView(view), reading: true, directoryId: projectId === project?.id ? directoryId : undefined,
      versionId: versionId ?? (projectId === project?.id ? state.versionId : undefined),
    })
  }
  function git(id?: number) {
    patch({ projectId: project?.id, from: 'directory', view: 'git',
      directoryId: id ?? directoryId, reading: true })
  }
  return { state, visible, choices, retained, retainSaved, stats, project, directoryId, enter, patch, select, git }
}

export type ProjectSession = ReturnType<typeof useProjectSession>
