'use client'

import { deriveBusinessLines, type BusinessLineSummary } from '../../../lib/business-lines'
import type { Requirement, Workspace } from '../../../lib/mygo'
import type { View } from '../../../lib/types'
import { ProjectEditor, type ProjectEditorInput } from '../../editors/project-editor'
import { RequirementEditor } from '../../editors/requirement-editor'
import { VersionEditor } from '../../editors/version-editor'
import { DirectionEditorDialog } from '../direction/direction-editor-dialog'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'
import { SearchDialog } from './search-dialog'

interface WorkspaceModalsProps {
  data: Workspace | null
  view: View
  versionId: number
  versionEditor?: number
  creatingRequirement: boolean
  initialDirection?: string
  directionEditor?: { open: boolean, editing?: BusinessLineSummary }
  projectEditor?: ProjectEditorInput
  searching: boolean
  onCloseVersionEditor: () => void
  onSavedVersion: (id: number) => void
  onCloseRequirementEditor: () => void
  onCloseDirectionEditor: () => void
  onSavedDirection: (name: string) => void
  onOpenBrowserSettings: () => void
  onOpenCreateRequirement: () => void
  onSavedRequirement: (id: number, targetVersion: number) => void
  onCloseProjectEditor: () => void
  onSavedProject: (id?: number) => void
  onCloseSearch: () => void
  onShowDirection: (name: string) => void
  onShowRequirement: (requirement: Requirement) => void
  onShowProject: (id: number) => void
  onShowDashboard: () => void
  onShowProjects: () => void
}

export function WorkspaceModals(props: WorkspaceModalsProps) {
  const {
    data, view, versionId, versionEditor, creatingRequirement, initialDirection, directionEditor, projectEditor, searching,
    onCloseVersionEditor, onSavedVersion, onCloseRequirementEditor, onCloseDirectionEditor, onSavedDirection, onOpenBrowserSettings,
    onOpenCreateRequirement, onSavedRequirement, onCloseProjectEditor, onSavedProject,
    onCloseSearch, onShowDirection, onShowRequirement, onShowProject, onShowDashboard, onShowProjects,
  } = props
  const derivedDirections = data ? deriveBusinessLines(data.requirements, []).lines : []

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
          versionId={versionId || data.versions.find(v => v.state === 'open')?.id || data.versions[0]?.id || 0}
          versions={data.versions}
          projects={data.projects}
          requirements={data.requirements}
          initialDirection={initialDirection}
          onClose={onCloseRequirementEditor}
          onBrowserSettings={onOpenBrowserSettings}
          onSaved={onSavedRequirement}
        />
      )}
      {data && directionEditor?.open && (
        <DirectionEditorDialog
          key={directionEditor.editing?.name ?? '__new__'}
          open={directionEditor.open}
          editing={directionEditor.editing}
          existingNames={derivedDirections.map(d => d.name)}
          onClose={onCloseDirectionEditor}
          onSaved={onSavedDirection}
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
          onDirection={onShowDirection}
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
