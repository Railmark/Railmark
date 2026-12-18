'use client'

import { Activity, useRef } from 'react'
import type { RefObject } from 'react'
import type { Project, Requirement, Version, Workspace } from '../../../lib/mygo'
import type { GitRequest, TeamView, View } from '../../../lib/types'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Spinner } from '../../ui/spinner'
import { Dashboard, type DashboardSession } from '../dashboard/dashboard'
import { DashboardLoading } from '../dashboard/dashboard-loading'
import { DirectionView } from '../direction/direction-view'
import { ProjectDetail } from '../project/project-detail'
import { ProjectLibrary } from '../project/project-library'
import { RequirementDetail, type RequirementNavigation } from '../requirement/requirement-detail'
import { TeamBotsPage } from '../team/team-bots-panel'
import { TeamMembersPage } from '../team/team-members-panel'
import { TeamSquadsPage } from '../team/team-squads-panel'
import { TeamWorkflowPage } from '../team/team-workflow-canvas'
import { RequirementPool, type PoolActions } from '../pool/requirement-pool'
import { VersionView } from '../version/version-view'
import styles from './shell.module.scss'

interface WorkspaceContentProps {
  poolRef?: RefObject<PoolActions | null>
  fromPool?: boolean
  onBrowserSettings?: () => void
  data: Workspace | null
  error: string
  actionError: string
  view: View
  activeDirection: string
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
  onCreateRequirement: (direction?: string, versionId?: number, squadId?: number) => void
  onCreateDirection?: () => void
  onEditDirection: (name: string) => void
  onShowDirection: (direction: string) => void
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
  const dashboardSession = useRef<DashboardSession | null>(null)
  const {
    data, error, actionError, view, activeDirection, version, requirement, project, newRequirementId, git,
    picking, detailNavigation, backLabel, onBack, onReload, onChanged, onCreateVersion,
    onEditVersion, onCreateRequirement, onCreateDirection, onEditDirection, onShowDirection, onShowVersion, onShowRequirement, onShowProjects,
    onShowProject, onPickProject, onEditProject, onTeamSection, onGit,
  } = props

  const pool = view === 'version' && !props.versionId
  return (
    <div className={pool ? styles.poolContent : view === 'team-workflow' ? styles.contentFull
      : view === 'dashboard' && !error && !actionError ? `${styles.content} ${styles.dashboardContent}` : styles.content}>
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
      {!data && !error && view !== 'dashboard' && (
        <p role="status" className="flex items-center gap-2 text-muted">
          <Spinner aria-hidden="true" />
          正在读取工作区…
        </p>
      )}
      {view === 'dashboard' && (data || !error) && (
        <DashboardLoading loading={!data}>
          {data && <Dashboard
            session={dashboardSession}
            data={data}
            onCreate={onCreateVersion}
            onCreateDirection={onCreateDirection}
            onVersion={onShowVersion}
            onDirection={onShowDirection}
            onRequirement={onShowRequirement}
            onProjects={onShowProjects}
            onProject={onShowProject}
            onPickProject={() => onPickProject()}
            onTeamSection={onTeamSection}
          />}
        </DashboardLoading>
      )}
      {data && view !== 'dashboard' && (
        <div className={pool ? 'min-h-0 min-w-0 flex-1 text-sm' : 'text-sm'}>
          {view === 'direction' && (
            <DirectionView
              direction={activeDirection}
              versions={data.versions}
              versionSortMode={data.versionSortMode}
              requirements={data.requirements}
              projects={data.projects}
              onCreateRequirement={onCreateRequirement}
              onEditDirection={onEditDirection}
              onOpenRequirement={onShowRequirement}
              onOpenVersion={id => onShowVersion(id)}
              onSelectDirection={onShowDirection}
              onProject={onShowProject}
              onGit={onGit}
            />
          )}
          {(pool || (view === 'requirement' && props.fromPool)) && (
            <Activity mode={pool ? 'visible' : 'hidden'}>
              <RequirementPool ref={props.poolRef} data={data} onBrowserSettings={props.onBrowserSettings} onOpen={onShowRequirement} />
            </Activity>
          )}
          {(view === 'version' || view === 'requirement') && version && !props.fromPool && (
            <Activity key={`version:${version.id}`} mode={view === 'version' ? 'visible' : 'hidden'}>
              <VersionView
                version={version}
                requirements={data.requirements.filter(item => item.versionId === version.id)}
                projects={data.projects}
                newRequirementId={newRequirementId}
                onEdit={() => onEditVersion(version.id)}
                onCreate={onCreateRequirement}
                onOpen={onShowRequirement}
                onDirection={onShowDirection}
                onProject={onShowProject}
                onGit={onGit}
              />
            </Activity>
          )}
          {view === 'requirement' && requirement && (
            <RequirementDetail
              ref={detailNavigation}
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
          {view === 'projects' && (
            <ProjectLibrary
              projects={data.projects}
              requirements={data.requirements}
              onOpen={onShowProject}
              importing={picking}
              onImport={() => onPickProject()}
            />
          )}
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
