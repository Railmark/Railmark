'use client'

import type { Requirement, Workspace } from '../../../lib/mygo'
import type { View } from '../../../lib/types'
import { ProjectEditor, type ProjectEditorInput } from '../../editors/project-editor'
import { RequirementEditor } from '../../editors/requirement-editor'
import { VersionEditor } from '../../editors/version-editor'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'
import { SearchDialog } from './search-dialog'

interface WorkspaceModalsProps {
  data: Workspace | null
  view: View
  versionId: number
  versionEditor?: number
  creatingRequirement: boolean
  projectEditor?: ProjectEditorInput
  searching: boolean
  onCloseVersionEditor: () => void
  onSavedVersion: (id: number) => void
  onCloseRequirementEditor: () => void
  onOpenBrowserSettings: () => void
  onOpenCreateRequirement: () => void
  onSavedRequirement: (id: number, targetVersion: number) => void
  onCloseProjectEditor: () => void
  onSavedProject: (id?: number) => void
  onCloseSearch: () => void
  onShowRequirement: (requirement: Requirement) => void
  onShowProject: (id: number) => void
  onShowDashboard: () => void
  onShowProjects: () => void
}

export function WorkspaceModals(props: WorkspaceModalsProps) {
  const {
    data, view, versionId, versionEditor, creatingRequirement, projectEditor, searching,
    onCloseVersionEditor, onSavedVersion, onCloseRequirementEditor, onOpenBrowserSettings,
    onOpenCreateRequirement, onSavedRequirement, onCloseProjectEditor, onSavedProject,
    onCloseSearch, onShowRequirement, onShowProject, onShowDashboard, onShowProjects,
  } = props

  return (
    <>
      {data && versionEditor !== undefined && (
        <VersionEditor
          version={data.versions.find(v => v.id === versionEditor)}
          onClose={onCloseVersionEditor}
          onSaved={onSavedVersion}
        />
      )}
      {data && creatingRequirement && (
        <RequirementEditor
          versionId={versionId}
          versions={data.versions}
          projects={data.projects}
          requirements={data.requirements}
          onClose={onCloseRequirementEditor}
          onBrowserSettings={onOpenBrowserSettings}
          onSaved={onSavedRequirement}
        />
      )}
      {projectEditor && (
        <ProjectEditor
          input={projectEditor}
          onClose={onCloseProjectEditor}
          onSaved={onSavedProject}
        />
      )}
      {data && searching && (
        <SearchDialog
          data={data}
          onClose={onCloseSearch}
          onRequirement={onShowRequirement}
          onProject={onShowProject}
          onCreateRequirement={versionId ? onOpenCreateRequirement : undefined}
          onToggleBoard={view === 'version' && versionId ? () => {
            const store = useVersionLists.getState()
            const current = store.filters[versionId] ?? emptyVersionFilters
            store.setFilters(versionId, { ...current, viewMode: current.viewMode === 'board' ? 'list' : 'board' })
          } : undefined}
          onDashboard={onShowDashboard}
          onProjects={onShowProjects}
        />
      )}
    </>
  )
}
