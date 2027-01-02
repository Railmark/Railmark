'use client'

import { t } from '@/lib/i18n'
import { Activity, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Project, Requirement, Version, Workspace } from '@/lib/mygo'
import type { OpenSource } from '@/lib/requirement-source'
import type { useWorkspaceNavigation } from './use-workspace-navigation'
import type { GitRequest, TeamView, View } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { WorkspaceErrorState } from '../shared/workspace-error-state'
import { ViewTransition } from '@/components/ui/view-transition'
import { Dashboard, type DashboardSession } from '../dashboard/dashboard'
import { DashboardLoading } from '../dashboard/dashboard-loading'
import { DirectionView } from '../direction/direction-view'
import type { ProjectSession } from '../project/use-project-session'
import { ProjectLibrary } from '../project/project-library'
import { RequirementDetail, type RequirementNavigation } from '../requirement/requirement-detail'
import { useCollab } from '@/lib/collab/store'
import { useTeamStore } from '@/lib/cloud/team-store'
import { CollabRoute } from './collab-route'
import { MyWorkPage } from '../team/my-work-page'
import { TeamBotsPage } from '../team/team-bots-panel'
import { TeamOrganization } from '../team/team-organization'
import { TeamWorkflowPage, type WorkflowNavigation } from '../team/team-workflow-canvas'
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
  projects: ProjectSession
  fromProjects?: boolean
  newRequirementId: number
  picking: boolean
  detailNavigation: RefObject<RequirementNavigation | null>
  workflowNavigation?: RefObject<WorkflowNavigation | null>
  backLabel: string
  onBack: () => void
  onReload: () => void
  onSettings?: () => void
  onChanged: () => void
  onCreateVersion: () => void
  onEditVersion: (id: number) => void
  onCreateRequirement: (direction?: string, versionId?: number, squadId?: number, plannedDate?: string) => void
  onCreateDirection?: () => void
  onEditDirection: (name: string) => void
  onShowDirection: (direction: string) => void
  onShowVersion: (id: number, highlightId?: number) => void
  onMatrixBoard: (id: number) => void
  onShowRequirement: (requirement: Requirement) => void
  origin?: ReturnType<typeof useWorkspaceNavigation>['origin']
  onOpenQueue: (requirement: Requirement) => void
  onOpenSource: OpenSource
  onShowProjects: () => void
  onShowProject: (id: number, triggerId?: string) => void
  onPickProject: (target?: Project) => void
  onEditProject: (project: Project) => void
  onTeamSection: (section: TeamView, resume?: boolean) => void
  onTeamDetail: (section: 'team-bots' | 'team-workflow', triggerId: string) => void
  onGit: (request?: GitRequest) => void
}

export function WorkspaceContent(props: WorkspaceContentProps) {
  const dashboardSession = useRef<DashboardSession | null>(null)
  const [workflowTarget, setWorkflowTarget] = useState<number>()
  const [squadTarget, setSquadTarget] = useState<{ id?: number, visit: number }>()
  const [botTarget, setBotTarget] = useState<{ id?: number, visit: number }>()
  const {
    data, error, actionError, view, activeDirection, version, requirement, newRequirementId,
    picking, detailNavigation, backLabel, onBack, onReload, onSettings, onChanged, onCreateVersion,
    onEditVersion, onCreateRequirement, onCreateDirection, onEditDirection, onShowDirection, onShowVersion, onShowRequirement, onShowProjects,
    onShowProject, onPickProject, onEditProject, onTeamSection, onTeamDetail, onGit,
  } = props

  const waitingForTeam = useTeamStore(s => !s.initialized && !s.error)
  const waitingForSessions = useCollab(s => view === 'collab' && !!s.loading && !s.sessions.length)
  const loading = !data || waitingForSessions || (view.startsWith('team-') && waitingForTeam)
  const projectsOpen = view === 'projects' || view === 'project'
  const organizing = view === 'team-squads' || view === 'team-members' || view === 'team-staffing'
  const pool = view === 'version' && !props.versionId
  const fullSplit = view === 'requirement' || view === 'collab' || pool || projectsOpen || view === 'team-bots' || organizing || view === 'my-work' || view === 'team-workflow'
  const origin = view === 'requirement' ? props.origin : undefined
  const sourceDirection = origin?.view === 'direction' ? origin.name : activeDirection
  const sourceVersion = origin?.view === 'version' ? data?.versions.find(item => item.id === origin.id) : version
  useEffect(() => {
    if (view !== 'team-workflow') setWorkflowTarget(undefined)
    if (view === 'team-squads' && squadTarget?.id !== undefined) setSquadTarget({ visit: squadTarget.visit })
    if (view === 'team-bots' && botTarget?.id !== undefined) setBotTarget({ visit: botTarget.visit })
  }, [view, squadTarget, botTarget])
  return (
    <div className={error && !data ? 'flex min-h-full min-w-0 flex-col' : fullSplit ? styles.poolContent
      : (view === 'dashboard' || (view === 'version' && !!props.versionId) || projectsOpen) && !error && !actionError ? `${styles.content} ${styles.dashboardContent}` : styles.content}>
      {error && !data && <WorkspaceErrorState message={error} onReload={onReload} onSettings={onSettings} />}
      {error && data && (
        <div className={fullSplit ? 'px-4 pt-3' : 'mb-3'}>
          <ErrorLine
            message={error}
            action={<Button type="button" size="xs" variant="outline" onClick={onReload}>{t('重试读取')}</Button>}
          />
        </div>
      )}
      {actionError && (
        <div className={fullSplit ? 'px-4 pt-3' : 'mb-3'}>
          <ErrorLine message={actionError} />
        </div>
      )}
      {(data || !error) && (
        <DashboardLoading loading={loading} page={pool ? 'pool' : view}>
          {data && view === 'dashboard' && (
            <ViewTransition
              transitionKey="route:dashboard"
              className={!data.versions.length ? 'flex min-h-0 flex-1 flex-col' : undefined}
            >
              <Dashboard
                session={dashboardSession}
                data={data}
                onCreate={onCreateVersion}
                onCreateDirection={onCreateDirection}
                onCreateRequirement={() => onCreateRequirement()}
                onVersion={onShowVersion}
                onDirection={onShowDirection}
                onRequirement={onShowRequirement}
                onProjects={onShowProjects}
                onProject={onShowProject}
                onPickProject={() => onPickProject()}
                onTeamSection={onTeamSection}
              />
            </ViewTransition>
          )}
          {data && view !== 'dashboard' && (
            <div className={fullSplit ? 'h-full min-h-0 min-w-0 text-sm' : 'text-sm'}>
              {(view === 'direction' || origin?.view === 'direction') && (
                <Activity mode={view === 'direction' ? 'visible' : 'hidden'}>
                  <ViewTransition transitionKey={`route:direction:${sourceDirection}`}>
                    <DirectionView
                      direction={sourceDirection}
                      versions={data.versions}
                      versionSortMode={data.versionSortMode}
                      requirements={data.requirements}
                      projects={data.projects}
                      onCreateRequirement={onCreateRequirement}
                      onEditDirection={onEditDirection}
                      onOpenRequirement={onShowRequirement}
                      onOpenSource={props.onOpenSource}
                      onOpenVersion={id => onShowVersion(id)}
                      onSelectDirection={onShowDirection}
                      onProject={onShowProject}
                      onGit={onGit}
                    />
                  </ViewTransition>
                </Activity>
              )}
              {(pool || (view === 'requirement' && props.fromPool)) && (
                <Activity mode={pool ? 'visible' : 'hidden'}>
                  <RequirementPool ref={props.poolRef} data={data} onBrowserSettings={props.onBrowserSettings}
                    onOpen={onShowRequirement} />
                </Activity>
              )}
              {(view === 'version' || origin?.view === 'version') && sourceVersion && (
                <Activity key={`version:${sourceVersion.id}`} mode={view === 'version' ? 'visible' : 'hidden'}>
                  <VersionView
                    active={view === 'version'}
                    version={sourceVersion}
                    onBackToMatrix={props.fromProjects ? onBack : undefined}
                    requirements={data.requirements.filter(item => item.versionId === sourceVersion.id)}
                    projects={data.projects}
                    newRequirementId={newRequirementId}
                    onEdit={() => onEditVersion(sourceVersion.id)}
                    onCreate={onCreateRequirement}
                    onOpen={onShowRequirement}
                    onOpenSource={props.onOpenSource}
                    onDirection={onShowDirection}
                    onProject={onShowProject}
                    onGit={onGit}
                  />
                </Activity>
              )}
              {view === 'requirement' && requirement && (
                <ViewTransition transitionKey="route:requirement" className="h-full min-h-0">
                  <RequirementDetail
                    ref={detailNavigation} fromPool={props.fromPool}
                    requirement={requirement}
                    projects={data.projects}
                    requirements={data.requirements}
                    versions={data.versions}
                    onBack={onBack}
                    backLabel={backLabel}
                    onChanged={onChanged}
                    onOpenRequirement={onShowRequirement}
                    onOpenQueue={props.onOpenQueue}
                    onProject={onShowProject}
                    onGit={onGit}
                  />
                </ViewTransition>
              )}
              {(projectsOpen || (view === 'requirement' && props.fromProjects)) && (
                <Activity mode={projectsOpen ? 'visible' : 'hidden'}>
                  <ProjectLibrary data={data} session={props.projects} onImport={onPickProject} importing={picking}
                    onRequirement={onShowRequirement} onEdit={onEditProject} onVersion={props.onMatrixBoard} />
                </Activity>
              )}
              {view === 'collab' && <CollabRoute onRequirement={onShowRequirement}
                onBack={props.origin?.view === 'my-work' && props.origin.section === 'inbox' ? onBack : undefined} />}
              {(view === 'my-work' || props.origin?.view === 'my-work') && (
                <Activity mode={view === 'my-work' ? 'visible' : 'hidden'}>
                  <ViewTransition transitionKey="route:my-work" className="h-full min-h-0">
                    <MyWorkPage
                      active={view === 'my-work'}
                      data={data}
                      onOpenRequirement={onShowRequirement}
                      onOpenSquad={id => {
                        setSquadTarget(prev => ({ id, visit: (prev?.visit ?? 0) + 1 }))
                        onTeamSection('team-squads', false)
                      }}
                      onOpenTeam={() => onTeamSection('team-members')}
                      onOpenProject={onShowProject}
                      onGit={onGit}
                    />
                  </ViewTransition>
                </Activity>
              )}
              {(organizing || view === 'team-bots' || view === 'team-workflow') && (
                <Activity mode={organizing ? 'visible' : 'hidden'}>
                  <TeamOrganization section={organizing ? view : 'team-squads'} onSectionChange={onTeamSection}
                    squadTarget={squadTarget}
                    onOpenBots={(triggerId, botId) => {
                      if (botId !== undefined) setBotTarget(prev => ({ id: botId, visit: (prev?.visit ?? 0) + 1 }))
                      onTeamDetail('team-bots', triggerId)
                    }}
                    onOpenWorkflow={(id, triggerId) => {
                      setWorkflowTarget(id)
                      onTeamDetail('team-workflow', triggerId)
                    }} />
                </Activity>
              )}
              {view === 'team-bots' && (
                <TeamBotsPage
                  botTarget={botTarget}
                  onOpenSquads={id => {
                    if (id !== undefined) setSquadTarget(previous => ({ id, visit: (previous?.visit ?? 0) + 1 }))
                    onTeamSection('team-squads', id === undefined)
                  }}
                  onOpenWorkflow={(id, triggerId) => {
                    setWorkflowTarget(id)
                    onTeamDetail('team-workflow', triggerId)
                  }}
                />
              )}
              {view === 'team-workflow' && (
                <ViewTransition transitionKey={`route:team-workflow:${workflowTarget ?? 0}`} className="h-full min-h-0">
                  <TeamWorkflowPage ref={props.workflowNavigation} initialWorkflowId={workflowTarget} />
                </ViewTransition>
              )}
            </div>
          )}
        </DashboardLoading>
      )}
    </div>
  )
}
