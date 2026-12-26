'use client'

import { deriveBusinessLines, useBusinessLines, type BusinessLineSummary } from '@/lib/business-lines'
import type { Requirement, Workspace } from '@/lib/mygo'
import type { TeamView, View } from '@/lib/types'
import { ProjectEditor, type ProjectEditorInput } from '@/components/editors/project-editor'
import { RequirementEditor } from '@/components/editors/requirement-editor'
import { VersionEditor } from '@/components/editors/version-editor'
import { DirectionEditorDialog } from '../direction/direction-editor-dialog'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'
import { SearchDialog } from './search-dialog'

interface WorkspaceModalsProps {
  data: Workspace | null
  view: View
  versionId: number
  versionEditor?: number
  preset?: { versionId?: number, squadId?: number, plannedDate?: string }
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
  onShowVersion: (id: number) => void
  onShowMyWork: () => void
  onShowTeam: (section: TeamView) => void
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
  const catalog = useBusinessLines(state => state.catalog)
  const derivedDirections = data ? deriveBusinessLines(data.requirements, catalog).lines : []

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
          versionId={props.preset?.versionId ?? (view === 'version' && data.versions.some(v => v.id === versionId && v.state === 'open') ? versionId : 0)}
          initialSquadId={props.preset?.squadId}
          initialPlannedDate={props.preset?.plannedDate}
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
          onVersion={props.onShowVersion}
          onMyWork={props.onShowMyWork}
          onTeam={props.onShowTeam}
          onRequirement={onShowRequirement}
          onDirection={onShowDirection}
          onProject={onShowProject}
          onCreateRequirement={onOpenCreateRequirement}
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
