'use client'

import { useCollabList, decisions } from '@/lib/collab/store'
import { t } from '@/lib/i18n'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LayoutDashboard, ListTodo, MessagesSquare, Plus, Search, UserCheck } from 'lucide-react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { eligibleRecipients } from '@/lib/planning/handoff-ownership'
import { handoffTasks } from '@/lib/planning/handoff-tasks'
import { useSidebarLayout } from '@/lib/appearance-options'
import type { Requirement, Version } from '@/lib/mygo'
import type { TeamView, View } from '@/lib/types'
import { readableError } from '@/lib/utils'
import { isVersionSortMode, versionsInState } from '@/lib/version-order'
import { useWorkspace } from '@/lib/workspace-store'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { Button } from '@/components/ui/button'
import { Sidebar as UISidebar, SidebarTrigger } from '@/components/ui/sidebar'
import {
  SidebarContent, SidebarFooter, SidebarGroupAction, SidebarHeader, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarSeparator,
} from '@/components/ui/sidebar-items'
import { useSidebar } from '@/components/ui/sidebar-provider'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DeleteVersionDialog } from '../version/delete-version-dialog'
import { findCurrentUserActor } from '../team/squad-actor-picker'
import { TeamSwitcher } from '../team/team-switcher'
import { SidebarDirections } from './sidebar-directions'
import { ActivityHeatmap, useSidebarActivity, VersionProgress, WorkspaceIdentity } from './sidebar-insights'
import { QuickProjects, SidebarProjects } from './sidebar-projects'
import { SidebarTeamMenu } from './sidebar-team-menu'
import { SidebarVersionList } from './sidebar-version-list'
import { SidebarVersionSort } from './sidebar-version-sort'
import styles from './sidebar.module.scss'
import motion from './sidebar-motion.module.scss'

interface SidebarProps {
  loading?: boolean
  versions: Version[]
  requirements?: Requirement[]
  versionId: number
  activeDirection?: string
  view?: View
  selectedProjectId?: number
  onDashboard: () => void
  onCollab?: () => void
  onMyWork?: () => void
  onDirection: (direction: string) => void
  onNewDirection: () => void
  onVersion: (id: number) => void
  onNewVersion: () => void
  onEditVersion: (id: number) => void
  onProjects: () => void
  onProject?: (id: number) => void
  onSearch?: () => void
  onTeamSection: (section: TeamView) => void
}

export function Sidebar({
  loading = false, versions, requirements = [], versionId, activeDirection = '', view, selectedProjectId,
  onDashboard, onMyWork, onCollab, onDirection, onNewDirection, onVersion, onNewVersion, onEditVersion, onProjects,
  onProject, onSearch, onTeamSection,
}: SidebarProps) {
  const layout = useSidebarLayout()
  const previousLayout = useRef(layout)
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (previousLayout.current !== layout && content.current) content.current.dataset.switched = 'true'
    previousLayout.current = layout
  }, [layout])
  const { setOpenMobile } = useSidebar()
  const dashboard = useRef<HTMLButtonElement>(null)
  const [deletion, setDeletion] = useState<{ version: Version, trigger: HTMLElement | null }>()
  const sortMode = useWorkspace(state => {
    const value = state.data?.versionSortMode ?? 'custom'
    return isVersionSortMode(value) ? value : 'custom'
  })
  const projects = useWorkspace(state => state.data?.projects) ?? []
  const projectId = useWorkspace(state => state.projectId)
  const setVersionSortMode = useWorkspace(state => state.setVersionSortMode)
  const [sortError, setSortError] = useState('')
  const activeVersion = view === 'version' || view === 'requirement' ? versionId : 0
  const poolActive = view === 'version' && !versionId
  const projectsActive = view === 'projects' || view === 'project'
  const current = projectsActive ? selectedProjectId ?? (view === 'project' ? projectId : 0) : 0
  const openVersions = versionsInState(versions, 'open', sortMode)
  const data = useWorkspace(state => state.data)
  const { user, teams, activeTeamId, actors } = useTeamStore()
  const cloud = teams.find(team => team.id === activeTeamId)?.source === 'cloud'
  const myActor = findCurrentUserActor(actors, cloud ? user?.id : 'local-owner')
    ?? (!cloud ? actors.find(a => a.kind === 'human' && a.enabled) : undefined)
  const myOpenReqs = myActor ? requirements.filter(r => r.state !== 'done' && r.state !== 'canceled'
    && (r.assigneeActorId === myActor.id || (!r.assigneeActorId && r.assignee === myActor.displayName))).length : 0
  const myPendingHandoffs = myActor && data?.planning
    ? handoffTasks(data, eligibleRecipients(actors)).filter(task => !task.frozen && task.ownerId === myActor.id).length : 0
  const sessions = useCollabList()
  const waiting = decisions(sessions, myActor?.id).length
  const active = sessions.filter(item => item.status === 'running').length + waiting
  const myWorkCount = myOpenReqs + myPendingHandoffs + waiting
  const pending = requirements.filter(item => !item.parentId && item.state !== 'done' && item.state !== 'canceled').length
  const activity = useSidebarActivity(layout === 'pulse', requirements)
  const context = activeVersion ? 'versions' : view === 'direction' ? 'directions' : 'projects'
  const [tab, setTab] = useState<string>(context)
  useEffect(() => {
    setTab(context)
  }, [layout, context, activeVersion, current, activeDirection])

  function navigate(action: () => void) {
    setOpenMobile(false)
    action()
  }

  const openVersion = (id: number) => navigate(() => onVersion(id))
  const openProjects = () => navigate(onProjects)
  const projectLinks = { projects, current, onProjects: openProjects, onOpen: (id: number) => navigate(() => onProject ? onProject(id) : onProjects()) }
  const directions = (
    <SidebarDirections requirements={requirements} activeDirection={activeDirection} directionActive={view === 'direction'}
      collapsed={layout === 'atrium'} activity={activity?.pending} onSelect={onDirection} onNewDirection={onNewDirection} />
  )
  const versionList = (archiveOnly = false) => (
    <>
      {sortError && !archiveOnly && <p role="alert" className="px-2 py-1 text-xs text-danger">{sortError}</p>}
      <SidebarVersionList versions={versions} requirements={requirements} versionId={activeVersion} mode={sortMode}
        archiveOnly={archiveOnly} onOpen={openVersion} onEdit={id => navigate(() => onEditVersion(id))}
        onDelete={(version, trigger) => setDeletion({ version, trigger })}
        actions={<>
          {versions.length > 0 && (
            <SidebarVersionSort mode={sortMode} onChange={async mode => {
              setSortError('')
              try {
                await setVersionSortMode(mode)
              } catch (error) {
                setSortError(readableError(error))
              }
            }} />
          )}
          <SidebarGroupAction title={t('新建版本')} aria-label={t('新建版本')} onClick={() => navigate(onNewVersion)}>
            <Plus />
          </SidebarGroupAction>
        </>} />
    </>
  )

  return (
    <>
      <UISidebar variant="inset" collapsible="offcanvas" aria-label={t('工作区导航')} className={`${styles.sidebarChrome} absolute h-full`}>
        <SidebarBrand onSearch={onSearch && (() => navigate(onSearch))} />
        <SidebarContent key={layout} ref={content} className={`${styles.content} ${motion.content}`} data-layout={layout} data-loading={loading}
          aria-busy={loading || undefined}>
          {activity && (loading ? <div aria-hidden="true"><ContentSkeleton rows={6} label="" /></div>
            : <ActivityHeatmap activity={activity} />)}
          {layout === 'atrium' && <WorkspaceIdentity count={loading ? undefined : projects.length} />}
          <nav aria-label={t('工作区')} className={motion.primary}>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton ref={dashboard} tooltip={t('版本工作台')} isActive={view === 'dashboard'} aria-label={t('版本工作台')}
                  aria-current={view === 'dashboard' ? 'page' : undefined} onClick={() => navigate(onDashboard)}>
                  <LayoutDashboard /><span>{t('版本工作台')}</span>
                  <span className={styles.counter} title={t('进行中版本')}>{openVersions.length}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={t('我的工作')} isActive={view === 'my-work'} aria-label={t('我的工作')}
                  aria-current={view === 'my-work' ? 'page' : undefined} onClick={() => onMyWork && navigate(onMyWork)}>
                  <UserCheck /><span>{t('我的工作')}</span>
                  <span className={styles.counter} title={t('待处理工作')}>{myWorkCount}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton className="relative" isActive={view === 'collab'} aria-label={t('协作空间')}
                  tooltip={t('协作空间 · {0} 个活跃', active)} aria-current={view === 'collab' ? 'page' : undefined}
                  onClick={() => navigate(onCollab ?? useWorkspace.getState().openCollab)}>
                  <MessagesSquare /><span>{t('协作空间')}</span>
                  {active > 0 && <span className={styles.counter}>{active}</span>}
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={t('需求池')} isActive={poolActive} aria-label={t('需求池')} aria-current={poolActive ? 'page' : undefined}
                  onClick={() => openVersion(0)}>
                  <ListTodo /><span>{t('需求池')}</span>
                  <span className={styles.counter} title={t('未完成主需求')}>{pending}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarProjects {...projectLinks} active={projectsActive} tree={layout === 'atrium' && !!onProject} />
              <SidebarTeamMenu view={view} onSelect={section => navigate(() => onTeamSection(section))} />
            </SidebarMenu>
          </nav>
          {loading ? <div aria-hidden="true"><ContentSkeleton rows={7} label="" /></div> : <>
            {layout === 'pulse' && directions}
            {layout === 'accord' ? (
              <>
                <VersionProgress version={openVersions[0]} requirements={requirements} onOpen={openVersion} onCreate={() => navigate(onNewVersion)} />
                <Tabs value={tab} onValueChange={setTab} className={styles.shortcuts}>
                  <TabsList className="w-full" aria-label={t('快捷入口')}>
                    <TabsTrigger value="projects">{t('常用项目')}</TabsTrigger>
                    <TabsTrigger value="versions">{t('版本')}</TabsTrigger>
                    <TabsTrigger value="directions">{t('业务线')}</TabsTrigger>
                  </TabsList>
                  <TabsContent value="projects">
                    <QuickProjects {...projectLinks} requirements={requirements} />
                  </TabsContent>
                  <TabsContent value="versions">{versionList()}</TabsContent>
                  <TabsContent value="directions">{directions}</TabsContent>
                </Tabs>
                {tab !== 'versions' && versions.some(version => version.state === 'released') && versionList(true)}
              </>
            ) : versionList()}
            {layout === 'atrium' && directions}
          </>}
        </SidebarContent>
        <SidebarSeparator />
        <SidebarFooter className="px-2 py-2">
          <TeamSwitcher />
        </SidebarFooter>
      </UISidebar>
      {deletion && (
        <DeleteVersionDialog version={deletion.version} onClose={() => setDeletion(undefined)}
          restoreFocus={() => {
            const target = deletion.trigger?.isConnected ? deletion.trigger : dashboard.current
            target?.focus({ preventScroll: true })
          }} />
      )}
    </>
  )
}

function SidebarBrand({ onSearch }: { onSearch?: () => void }) {
  const { isMobile } = useSidebar()
  const collapseByKey = useRef(false)
  return (
    <SidebarHeader className="shrink-0 px-2.5 py-0">
      <div className={styles.sidebarTitlebar} data-mobile={isMobile}>
        <span className={styles.sidebarBrand}>
          <svg width="26" height="26" viewBox="4 4 24 24" fill="none" aria-hidden="true">
            <path d="M9 23V9h7.2a5.2 5.2 0 0 1 0 10.4H12.4M16 19.4 22 23" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="24" cy="9" r="2.4" fill="var(--accent-soft-foreground)" />
          </svg>
          <span>Railmark</span>
        </span>
        {onSearch && <Button type="button" size="icon-sm" variant="ghost" className={styles.sidebarSearch}
          title={t('搜索工作区')} onClick={onSearch}><Search /></Button>}
        {!isMobile && (
          <SidebarTrigger
            id="sidebar-collapse-trigger"
            aria-label={t('收起侧栏')}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') collapseByKey.current = true
            }}
            onClick={event => {
              if (collapseByKey.current) {
                collapseByKey.current = false
                requestAnimationFrame(() => document.getElementById('sidebar-expand-trigger')?.focus({ preventScroll: true }))
              } else {
                event.currentTarget.blur()
                requestAnimationFrame(() => document.getElementById('sidebar-expand-trigger')?.blur())
              }
            }}
          />
        )}
      </div>
    </SidebarHeader>
  )
}
