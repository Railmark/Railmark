'use client'
import { KickoffNotice } from '../kickoff/agent-binding'
import { useConsultNode } from '@/lib/consult/device'
import { useCollabSync } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { deriveBusinessLines, UNASSIGNED_DIRECTION, useBusinessLines, type BusinessLineSummary } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCloudRealtime } from '@/lib/cloud/use-cloud-realtime'
import { Desk, type Project } from '@/lib/mygo'
import { readableError } from '@/lib/utils'
import { isLocalGitAvailable } from '@/lib/workspace-adapter'
import { resolveGitRequest } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { detectAutomation } from '@/components/automation/automation-settings-state'
import type { ProjectEditorInput } from '@/components/editors/project-editor'
import { ScrollArea } from '@/components/ui/scroll-area'
import { WorkspaceMotionProvider } from '@/components/ui/view-transition'
import { SidebarInset } from '@/components/ui/sidebar'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { useProjectSession } from '../project/use-project-session'
import type { PoolActions } from '../pool/requirement-pool'
import { Sidebar } from '../sidebar/sidebar'
import { useMyWorkSummary } from '../sidebar/use-my-work-summary'
import { InviteClaimDialog } from '../team/invite-claim-dialog'
import { SettingsIsland } from './settings-island'
import styles from './shell.module.scss'
import { useWorkspaceSettingsRoute } from './use-ai-settings-route'
import { useLinearShortcuts } from './use-linear-shortcuts'
import { useTrayActions } from './use-tray-actions'
import { useWorkspaceNavigation } from './use-workspace-navigation'
import { WorkspaceContent } from './workspace-content'
import { WorkspaceModals } from './workspace-modals'
import { WorkspacePanels } from './workspace-panels'
import { WorkspaceSettingsPage } from './workspace-settings-page'
import { InboxProvider } from '../inbox/provider'
import { Messages } from '../discussion/messages'
import { RoomProvider } from '../collab/rooms'
import { WorkspaceHeaderProvider } from './workspace-header-layout'
import { WorkspaceToolbar } from './workspace-toolbar'
import { generation, scopeKey } from '@/lib/cloud/scope'
export function WorkspaceApp() {
  useLocale()
  const scope = useTeamStore(scopeKey)
  const initialized = useTeamStore(state => state.initialized)
  const bootstrap = useTeamStore(state => state.bootstrap)
  useEffect(() => { void bootstrap() }, [bootstrap])
  return <RoomProvider key={scope}><WorkspaceSession ready={initialized} /></RoomProvider>
}
function WorkspaceSession({ ready }: { ready: boolean }) {
  const { data, error, view, activeDirection, versionId, requirementId, projectId,
    newRequirementId, git: gitRequest, setGit, reload } = useWorkspace()
  const pool = useRef<PoolActions>(null)
  const inPool = view === 'version' && !versionId
  const teamError = useTeamStore(s=>s.error)
  const catalog = useBusinessLines(state => state.catalog)
  useCloudRealtime()
  useConsultNode()
  const token = generation()
  const [versionEditor, editVersion] = useState<number>()
  const [creatingRequirement, setCreatingRequirement] = useState(false)
  const [preset, setPreset] = useState<{ versionId?: number, squadId?: number, plannedDate?: string }>({})
  const [requirementDirection, setRequirementDirection] = useState<string | undefined>()
  const [directionEditor, setDirectionEditor] = useState<{ open: boolean, editing?: BusinessLineSummary }>()
  const [projectEditor, editProject] = useState<ProjectEditorInput>()
  const [searching, setSearching] = useState(false)
  const [picking, setPicking] = useState(false)
  const [actionError, setActionError] = useState('')
  const settings = useWorkspaceSettingsRoute()
  const settingsOpen = settings.open
  const git = useMemo(() => resolveGitRequest(data, gitRequest), [data, gitRequest])
  const version = data?.versions.find(item => item.id === versionId)
  const requirement = data?.requirements.find(item => item.id === requirementId)
  const projectView = view === 'projects' || view === 'project'
  const projects = useProjectSession(projectView || view === 'requirement' ? data : null)
  const directionView = view === 'direction'
  const teamOrganization = view === 'team-squads' || view === 'team-members' || view === 'team-staffing'
  useCollabSync()
  const collab = view === 'collab'
  const myWork = view === 'my-work'
  const teamView = teamOrganization || view === 'team-bots' || view === 'team-workflow'
  const modalOpen = versionEditor !== undefined || creatingRequirement || !!projectEditor || Boolean(directionEditor?.open)
  const { viewport, detailNavigation, workflowNavigation, showDashboard, showMyWork, showInbox, showInboxTarget, showCollab, showDirection, showVersion, showRequirement,
    showProjects, showProject, showMatrixBoard, showTeam, showTeamDetail, back, backLabel, backToOrigin, fromPool, fromProjects, origin, openQueue, showSource } =
    useWorkspaceNavigation({ pool, view, activeDirection, versionId, requirementId, projectId, data, enterProject: projects.enter })

  useEffect(() => { if (ready) void reload().catch(() => {}) }, [ready, reload, token])
  useEffect(() => { void detectAutomation() }, [])
  useLinearShortcuts({
    enabled: !!data && !modalOpen && !settingsOpen && !searching,
    settingsEnabled: !!data && !modalOpen && !searching,
    view,
    versionId,
    onSearch: () => setSearching(true),
    onSettings: settings.toggle,
    onCreateRequirement: () => {
      if (inPool && pool.current) return pool.current.create()
      setRequirementDirection(directionView && activeDirection !== UNASSIGNED_DIRECTION ? activeDirection : undefined)
      setCreatingRequirement(true)
    },
  })

  useTrayActions({ editorOpen: modalOpen, showWorkspace,
    showVersion, openNewRequirement: () => {
      setRequirementDirection(directionView && activeDirection !== UNASSIGNED_DIRECTION ? activeDirection : undefined)
      setCreatingRequirement(true)
    } })
  function showWorkspace(action: () => void): void {
    settings.close(false)
    action()
  }
  function reloadThen(navigate?: () => void): void {
    void reload().then(() => { if (token === generation()) navigate?.() }).catch(() => {})
  }

  async function pickProject(target?: Project): Promise<void> {
    if (picking) return
    if (!isLocalGitAvailable()) {
      if (target) {
        setActionError(t('云端或网页模式下暂不支持追加本地目录，可直接新建或编辑云端项目。'))
      } else {
        setActionError('')
        editProject({ kind: 'create-remote' })
      }
      return
    }
    setPicking(true)
    setActionError('')
    try {
      const preview = await Desk.pickDirectory()
      if (preview.path) editProject({ kind: 'import', preview, project: target })
    } catch (problem) {
      setActionError(readableError(problem))
    } finally {
      setPicking(false)
    }
  }

  function openCreateRequirement(dir?: string, target?: number, squadId?: number, plannedDate?: string): void {
    if (inPool && pool.current && !target) return pool.current.create()
    setPreset({ versionId: target, squadId, plannedDate })
    setRequirementDirection(dir || undefined)
    setCreatingRequirement(true)
  }
  function openEditDirection(name: string): void {
    const summary = data ? deriveBusinessLines(data.requirements, catalog).lines.find(line => line.name === name) : undefined
    setDirectionEditor({ open: true, editing: summary })
  }

  const source = view === 'requirement' ? origin : undefined
  const area = source?.view ?? view
  const areaVersionId = source?.view === 'version' ? source.id : versionId
  const projectArea = projectView || (view === 'requirement' && fromProjects)
  const poolArea = inPool || (view === 'requirement' && (fromPool || (!source && !versionId)))
  const breadcrumb = area === 'collab' ? t('协作空间') : poolArea ? t('需求池') : area === 'my-work' ? t('我的工作')
    : area.startsWith('team-') ? t('组织与 Bot') : projectArea ? t('本地项目') : area === 'direction' ? t('业务线') : t('版本工作台')
  function goHome() {
    if (source) backToOrigin()
    else if (poolArea) showVersion(0)
    else if (collab) showCollab()
    else if (myWork) showMyWork()
    else if (teamView) showTeam('team-squads')
    else if (projectView) showProjects()
    else showDashboard()
  }

  const context = view === 'requirement' && fromProjects ? projects.project?.name
    : area === 'direction' ? (activeDirection === UNASSIGNED_DIRECTION ? t('未归属业务线') : activeDirection)
      : area.startsWith('team-') ? (area === 'team-bots' ? t('Bot 机器') : area === 'team-workflow' ? t('编排流') : t('团队与成员'))
        : source?.view === 'my-work' && source.section === 'inbox' ? t('收件箱')
          : !poolArea && (area === 'version' || area === 'requirement') ? data?.versions.find(item => item.id === areaVersionId)?.name : undefined
  const fullHeight = view === 'requirement' || inPool || projectView || teamView || collab || myWork
  const isVersionCanvas = !settingsOpen && (view === 'dashboard' || (view === 'version' && Boolean(versionId)))
  const myWorkSummary = useMyWorkSummary(data?.requirements)

  return (
    <InboxProvider blocked={modalOpen || searching} show={() => showWorkspace(showInbox)}
      navigate={(item, located, problem) => showWorkspace(() => showInboxTarget(item, located, problem))}>
    <SidebarProvider className={styles.layout}>
      <div className={styles.workspace}>
        <Sidebar
          loading={!data && !error && !teamError}
          versions={data?.versions ?? []}
          requirements={data?.requirements ?? []}
          versionId={poolArea ? 0 : areaVersionId}
          activeDirection={activeDirection}
          view={settingsOpen ? undefined : poolArea ? 'version' : projectArea ? 'projects' : area}
          selectedProjectId={projectArea ? (projects.project?.id ?? 0) : undefined}
          onSearch={() => setSearching(true)}
          onProject={id => showWorkspace(() => showProject(id))} onDashboard={() => showWorkspace(showDashboard)}
          onCollab={() => showWorkspace(showCollab)} onMyWork={() => showWorkspace(showMyWork)} onDirection={dir => showWorkspace(() => showDirection(dir))}
          onNewDirection={() => setDirectionEditor({ open: true })} onVersion={id => showWorkspace(() => showVersion(id))}
          onNewVersion={() => showWorkspace(() => editVersion(0))} onEditVersion={id => showWorkspace(() => editVersion(id))}
          onProjects={() => showWorkspace(showProjects)} onTeamSection={section => showWorkspace(() => showTeam(section))} />
        <SidebarInset className={`${styles.insetWrap} bg-transparent`}>
          <WorkspaceMotionProvider>
          <WorkspaceHeaderProvider settingsOpen={settingsOpen}>
          <div className={styles.canvasIsland} data-workbench={!isVersionCanvas || undefined} data-dashboard={(view === 'dashboard' || view === 'version' || inPool || view === 'team-bots' || view === 'team-workflow' || projectArea || teamOrganization || collab || myWork) && !settingsOpen}>
            <WorkspaceToolbar
              messages={data && <Messages />}
              area={settingsOpen ? t('工作区设置') : breadcrumb}
              context={settingsOpen ? undefined : context}
              details={!settingsOpen && view === 'requirement'} onHome={goHome}
              onContext={settingsOpen || view !== 'requirement' ? undefined : source ? backToOrigin : () => showVersion(versionId)}
              onSearch={() => setSearching(true)} loaded={!!data} settingsOpen={settingsOpen} onSettings={settings.toggle}
              onMyWork={() => showWorkspace(showMyWork)}
              myWorkSummary={{ active: area === 'my-work', pendingCount: myWorkSummary.pendingActionCount, openCount: myWorkSummary.myOpenReqs }}
            />
            {ready && data && !settingsOpen && <KickoffNotice open={() => settings.openSection('ai')} />}
            {settingsOpen && (
              <SettingsIsland error={actionError}>
                <WorkspaceSettingsPage
                  section={settings.section}
                  onSection={settings.openSection}
                  onBack={() => settings.close()}
                  onError={setActionError}
                />
              </SettingsIsland>
            )}
            <WorkspacePanels hidden={settingsOpen} request={git} onClose={() => setGit(undefined)}
              onProject={(id, source) => showProject(id, undefined, source)} onConflict={showRequirement}>
              <ScrollArea viewportProps={{ ref: viewport,
                className: !data && (teamError || error) ? 'h-full overflow-y-auto' : fullHeight ? 'h-full overflow-hidden' : 'h-auto',
                style: { '--scroll-shadow-size': fullHeight ? '0px' : view === 'dashboard' || view === 'version' ? '4px' : 'var(--workspace-scroll-fade, 40px)' } as CSSProperties }}
                className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden">
                <WorkspaceContent
                  poolRef={pool} fromPool={fromPool} onBrowserSettings={() => settings.openSection('browser')}
                  data={data} error={teamError || error} actionError={actionError} view={view} activeDirection={activeDirection}
                  version={version} versionId={versionId} requirement={requirement} projects={projects} fromProjects={fromProjects}
                  newRequirementId={newRequirementId} picking={picking}
                  detailNavigation={detailNavigation} workflowNavigation={workflowNavigation} backLabel={backLabel} onBack={back}
                  onReload={() => teamError ? void useTeamStore.getState().bootstrap() : reloadThen()}
                  onSettings={() => settings.openSection()}
                  onChanged={() => reloadThen()}
                  onCreateVersion={() => editVersion(0)} onEditVersion={editVersion}
                  onCreateRequirement={openCreateRequirement}
                  onCreateDirection={() => setDirectionEditor({ open: true })}
                  onEditDirection={openEditDirection}
                  onShowDirection={showDirection}
                  onShowVersion={showVersion} onMatrixBoard={showMatrixBoard} onShowRequirement={showRequirement}
                  origin={origin} onOpenQueue={openQueue} onOpenSource={showSource}
                  onShowProjects={showProjects} onShowProject={showProject}
                  onPickProject={target => void pickProject(target)}
                  onEditProject={target => editProject({ kind: 'rename', project: target })}
                  onTeamSection={(section, resume) => showWorkspace(() => showTeam(section, resume))}
                  onTeamDetail={showTeamDetail}
                  onGit={setGit}
                />
              </ScrollArea>
            </WorkspacePanels>
          </div>
          </WorkspaceHeaderProvider>
          </WorkspaceMotionProvider>
        </SidebarInset>
      </div>
      <WorkspaceModals
        data={data} view={view} versionId={versionId} versionEditor={versionEditor}
        preset={preset} creatingRequirement={creatingRequirement} initialDirection={requirementDirection} directionEditor={directionEditor}
        projectEditor={projectEditor} searching={searching}
        onCloseVersionEditor={() => editVersion(undefined)}
        onSavedVersion={id => { editVersion(undefined); reloadThen(() => showVersion(id)) }}
        onCloseRequirementEditor={() => { setCreatingRequirement(false); setPreset({}); setRequirementDirection(undefined) }}
        onCloseDirectionEditor={() => setDirectionEditor(undefined)}
        onSavedDirection={name => { setDirectionEditor(undefined); showWorkspace(() => showDirection(name)) }}
        onOpenBrowserSettings={() => { setCreatingRequirement(false); setPreset({}); settings.openSection('browser') }}
        onOpenCreateRequirement={() => openCreateRequirement()}
        onSavedRequirement={(id, targetVersion) => {
          const stayInDirection = view === 'direction'
          setCreatingRequirement(false)
          setPreset({})
          setRequirementDirection(undefined)
          reloadThen(() => { if (!stayInDirection) showVersion(targetVersion, id) })
        }}
        onCloseProjectEditor={() => editProject(undefined)}
        onSavedProject={id => {
          editProject(undefined)
          if (projectView && id && projects.project?.id === id) {
            projects.retainSaved(id)
            reloadThen()
            return
          }
          reloadThen(() => {
            if (id) showProject(id)
            else showProjects()
          })
        }}
        onCloseSearch={() => setSearching(false)}
        onShowVersion={showVersion} onShowMyWork={showMyWork} onShowTeam={section => showTeam(section, false)}
        onShowDirection={name => showWorkspace(() => showDirection(name))}
        onShowRequirement={item => showWorkspace(() => showRequirement(item))}
        onShowProject={id => showWorkspace(() => showProject(id))}
        onShowDashboard={() => showWorkspace(showDashboard)}
        onShowProjects={() => showWorkspace(showProjects)}
      />
      <InviteClaimDialog onJoined={() => { showWorkspace(() => showTeam('team-squads')); void reload().catch(() => {}) }} />
    </SidebarProvider>
    </InboxProvider>
  )
}
