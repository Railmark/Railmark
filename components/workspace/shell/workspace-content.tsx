'use client'

import { Activity } from 'react'
import type { RefObject } from 'react'
import type { Project, Requirement, Version, Workspace } from '../../../lib/mygo'
import type { GitRequest, TeamView, View } from '../../../lib/types'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'
import { Dashboard } from '../dashboard/dashboard'
import { ProjectDetail } from '../project/project-detail'
import { ProjectLibrary } from '../project/project-library'
import { RequirementDetail, type RequirementNavigation } from '../requirement/requirement-detail'
import { TeamBotsPage } from '../team/team-bots-panel'
import { TeamMembersPage } from '../team/team-members-panel'
import { TeamSquadsPage } from '../team/team-squads-panel'
import { TeamWorkflowPage } from '../team/team-workflow-canvas'
import { VersionView } from '../version/version-view'
import styles from './shell.module.scss'

interface WorkspaceContentProps {
  data: Workspace | null
  error: string
  actionError: string
  view: View
  version?: Version
  versionId: number
  requirement?: Requirement
  project?: Project
  newRequirementId: number
  git?: GitRequest
  picking: boolean
  detailNavigation: RefObject<RequirementNavigation | null>
  backLabel: string
  onBack: () => void
  onReload: () => void
  onChanged: () => void
  onCreateVersion: () => void
  onEditVersion: (id: number) => void
  onCreateRequirement: () => void
  onShowVersion: (id: number, highlightId?: number) => void
  onShowRequirement: (requirement: Requirement) => void
  onShowProjects: () => void
  onShowProject: (id: number, triggerId?: string) => void
  onPickProject: (target?: Project) => void
  onEditProject: (project: Project) => void
  onTeamSection: (section: TeamView) => void
  onGit: (request?: GitRequest) => void
}

export function WorkspaceContent(props: WorkspaceContentProps) {
  const {
    data, error, actionError, view, version, requirement, project, newRequirementId, git,
    picking, detailNavigation, backLabel, onBack, onReload, onChanged, onCreateVersion,
    onEditVersion, onCreateRequirement, onShowVersion, onShowRequirement, onShowProjects,
    onShowProject, onPickProject, onEditProject, onTeamSection, onGit,
  } = props

  return (
    <div className={view === 'team-workflow' ? styles.contentFull : styles.content}>
      {error && (
        <div className="mb-4 space-y-2">
          <ErrorLine message={error} />
          <Button type="button" size="sm" variant="outline" onClick={onReload}>重试读取</Button>
        </div>
      )}
      {actionError && (
        <div className="mb-4">
          <ErrorLine message={actionError} />
        </div>
      )}
      {!data && !error && (
        <p role="status" className="flex items-center gap-2 text-muted">
          <Spinner aria-hidden="true" />
          正在读取工作区…
        </p>
      )}
      {data && (
        <div className="text-sm">
          {view === 'dashboard' && (
            <Dashboard
              data={data}
              onCreate={onCreateVersion}
              onVersion={onShowVersion}
              onRequirement={onShowRequirement}
              onProjects={onShowProjects}
              onProject={onShowProject}
              onPickProject={() => onPickProject()}
              onTeamSection={onTeamSection}
            />
          )}
          {(view === 'version' || view === 'requirement') && version && (
            <Activity key={`version:${version.id}`} mode={view === 'version' ? 'visible' : 'hidden'}>
              <VersionView
                version={version}
                requirements={data.requirements.filter(item => item.versionId === version.id)}
                projects={data.projects}
                newRequirementId={newRequirementId}
                onEdit={() => onEditVersion(version.id)}
                onCreate={onCreateRequirement}
                onOpen={onShowRequirement}
                onProject={onShowProject}
                onGit={onGit}
              />
            </Activity>
          )}
          {view === 'requirement' && requirement && version && (
            <RequirementDetail
              ref={detailNavigation}
              key={`requirement:${requirement.id}`}
              requirement={requirement}
              projects={data.projects}
              requirements={data.requirements}
              versions={data.versions}
              onBack={onBack}
              backLabel={backLabel}
              onChanged={onChanged}
              onOpenRequirement={onShowRequirement}
              onProject={onShowProject}
              onGit={onGit}
            />
          )}
          <Activity mode={view === 'projects' ? 'visible' : 'hidden'}>
            <ProjectLibrary
              projects={data.projects}
              requirements={data.requirements}
              onOpen={onShowProject}
              importing={picking}
              onImport={() => onPickProject()}
            />
          </Activity>
          {view === 'project' && project && (
            <ProjectDetail
              project={project}
              requirements={data.requirements}
              versions={data.versions}
              onBack={onBack}
              backLabel={backLabel}
              activeDirectoryId={git?.directoryId}
              onRename={() => onEditProject(project)}
              onAddDirectory={() => onPickProject(project)}
              importing={picking}
              onRequirement={onShowRequirement}
              onGit={onGit}
            />
          )}
          {view === 'team-squads' && <TeamSquadsPage onOpenWorkflow={() => onTeamSection('team-workflow')} />}
          {view === 'team-members' && <TeamMembersPage />}
          {view === 'team-bots' && (
            <TeamBotsPage
              onOpenSquads={() => onTeamSection('team-squads')}
              onOpenWorkflow={() => onTeamSection('team-workflow')}
            />
          )}
          {view === 'team-workflow' && <TeamWorkflowPage />}
        </div>
      )}
    </div>
  )
}
