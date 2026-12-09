'use client'

import { useEffect, useMemo, useState } from 'react'
import { Desk, type Project } from '../../../lib/mygo'
import { readableError } from '../../../lib/utils'
import { resolveGitRequest } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { AISettingsPage } from '../../automation/ai-settings-page'
import { detectAutomation } from '../../automation/automation-settings-state'
import { BrowserSettingsPage } from '../../automation/browser-settings-page'
import type { ProjectEditorInput } from '../../editors/project-editor'
import { ScrollArea } from '../../ui/scroll-area'
import { SidebarInset } from '../../ui/sidebar'
import { SidebarProvider } from '../../ui/sidebar-provider'
import { Sidebar } from '../sidebar/sidebar'
import { SettingsIsland } from './settings-island'
import styles from './shell.module.scss'
import { useAISettingsRoute, useBrowserSettingsRoute } from './use-ai-settings-route'
import { useLinearShortcuts } from './use-linear-shortcuts'
import { useTrayActions } from './use-tray-actions'
import { useWorkspaceNavigation } from './use-workspace-navigation'
import { WorkspaceContent } from './workspace-content'
import { WorkspaceModals } from './workspace-modals'
import { WorkspacePanels } from './workspace-panels'
import { WorkspaceToolbar } from './workspace-toolbar'

export function WorkspaceApp() {
  const { data, error, view, versionId, requirementId, projectId,
    newRequirementId, git: gitRequest, setGit, reload } = useWorkspace()
  const [versionEditor, editVersion] = useState<number>()
  const [creatingRequirement, setCreatingRequirement] = useState(false)
  const [projectEditor, editProject] = useState<ProjectEditorInput>()
  const [searching, setSearching] = useState(false)
  const [picking, setPicking] = useState(false)
  const [actionError, setActionError] = useState('')
  const aiSettings = useAISettingsRoute()
  const browserSettings = useBrowserSettingsRoute()
  const settingsOpen = aiSettings.open || browserSettings.open
  const git = useMemo(() => resolveGitRequest(data, gitRequest), [data, gitRequest])
  const version = data?.versions.find(item => item.id === versionId)
  const requirement = data?.requirements.find(item => item.id === requirementId)
  const project = data?.projects.find(item => item.id === projectId)
  const projectView = view === 'projects' || view === 'project'
  const modalOpen = versionEditor !== undefined || creatingRequirement || !!projectEditor
  const { viewport, detailNavigation, showDashboard, showVersion, showRequirement,
    showProjects, showProject, back, backLabel } =
    useWorkspaceNavigation({ view, versionId, requirementId, projectId, data })

  useEffect(() => {
    void reload().catch(() => {})
  }, [reload])

  useEffect(() => { void detectAutomation() }, [])

  useLinearShortcuts({
    enabled: !!data && !modalOpen && !settingsOpen && !searching,
    view,
    versionId,
    onSearch: () => setSearching(true),
    onCreateRequirement: () => setCreatingRequirement(true),
  })

  useTrayActions({ editorOpen: modalOpen, showWorkspace,
    showVersion, openNewRequirement: () => setCreatingRequirement(true) })

  function showWorkspace(action: () => void): void {
    aiSettings.close(false)
    browserSettings.close(false)
    action()
  }

  function reloadThen(navigate?: () => void): void {
    void reload().then(() => navigate?.()).catch(() => {})
  }

  async function pickProject(target?: Project): Promise<void> {
    if (picking) return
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

  const breadcrumb = projectView ? '本地项目' : '版本工作台'
  const context = projectView
    ? (view === 'project' ? project?.name : undefined)
    : (view === 'dashboard' ? undefined : version?.name)

  return (
    <SidebarProvider className={styles.layout}>
      <WorkspaceToolbar
        area={aiSettings.open ? 'AI 设置' : browserSettings.open ? '网页读取' : breadcrumb}
        context={settingsOpen ? undefined : context}
        details={!settingsOpen && view === 'requirement'}
        onHome={projectView ? showProjects : showDashboard}
        onContext={view === 'requirement' ? () => showVersion(versionId) : undefined}
        onSearch={() => setSearching(true)}
        loaded={!!data}
        onActionError={setActionError}
        aiSettingsOpen={aiSettings.open}
        onAISettings={aiSettings.show}
        browserSettingsOpen={browserSettings.open}
        onBrowserSettings={browserSettings.show}
      />
      <div className={styles.workspace}>
        <Sidebar
          versions={data?.versions ?? []}
          versionId={versionId}
          view={settingsOpen ? undefined : view}
          onDashboard={() => showWorkspace(showDashboard)}
          onVersion={id => showWorkspace(() => showVersion(id))}
          onNewVersion={() => showWorkspace(() => editVersion(0))}
          onEditVersion={id => showWorkspace(() => editVersion(id))}
          onProjects={() => showWorkspace(showProjects)}
        />
        <SidebarInset className="min-h-0 min-w-0 bg-transparent">
          {settingsOpen && (
            <SettingsIsland error={actionError}>
              {aiSettings.open ? <AISettingsPage onBack={() => aiSettings.close()} />
                : <BrowserSettingsPage onBack={() => browserSettings.close()} />}
            </SettingsIsland>
          )}
          <WorkspacePanels hidden={settingsOpen} request={git} onClose={() => setGit(undefined)}
            onProject={(id, source) => showProject(id, undefined, source)} onConflict={showRequirement}>
            <ScrollArea viewportProps={{ ref: viewport, className: 'h-auto [scrollbar-gutter:stable]' }}
              className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden">
              <WorkspaceContent
                data={data} error={error} actionError={actionError} view={view}
                version={version} versionId={versionId} requirement={requirement} project={project}
                newRequirementId={newRequirementId} git={git} picking={picking}
                detailNavigation={detailNavigation} backLabel={backLabel} onBack={back}
                onReload={() => reloadThen()} onChanged={() => reloadThen()}
                onCreateVersion={() => editVersion(0)} onEditVersion={editVersion}
                onCreateRequirement={() => setCreatingRequirement(true)}
                onShowVersion={showVersion} onShowRequirement={showRequirement}
                onShowProjects={showProjects} onShowProject={showProject}
                onPickProject={target => void pickProject(target)}
                onEditProject={target => editProject({ kind: 'rename', project: target })}
                onGit={setGit}
              />
            </ScrollArea>
          </WorkspacePanels>
        </SidebarInset>
      </div>
      <WorkspaceModals
        data={data} view={view} versionId={versionId} versionEditor={versionEditor}
        creatingRequirement={creatingRequirement} projectEditor={projectEditor} searching={searching}
        onCloseVersionEditor={() => editVersion(undefined)}
        onSavedVersion={id => { editVersion(undefined); reloadThen(() => showVersion(id)) }}
        onCloseRequirementEditor={() => setCreatingRequirement(false)}
        onOpenBrowserSettings={() => { setCreatingRequirement(false); browserSettings.show() }}
        onOpenCreateRequirement={() => setCreatingRequirement(true)}
        onSavedRequirement={(id, targetVersion) => { setCreatingRequirement(false); reloadThen(() => showVersion(targetVersion, id)) }}
        onCloseProjectEditor={() => editProject(undefined)}
        onSavedProject={id => {
          editProject(undefined)
          reloadThen(() => { if (id) showProject(id); else showProjects() })
        }}
        onCloseSearch={() => setSearching(false)}
        onShowRequirement={showRequirement} onShowProject={showProject}
        onShowDashboard={() => showWorkspace(showDashboard)}
        onShowProjects={() => showWorkspace(showProjects)}
      />
    </SidebarProvider>
  )
}
