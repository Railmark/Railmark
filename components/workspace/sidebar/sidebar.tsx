'use client'

import { t } from '@/lib/i18n'
import { useRef, useState } from 'react'
import { usePersonalMessages } from '../inbox/provider'
import { LayoutDashboard, ListTodo, MessagesSquare, Plus, Search } from 'lucide-react'
import type { Requirement, Version } from '@/lib/mygo'
import type { TeamView, View } from '@/lib/types'
import { cn, readableError } from '@/lib/utils'
import { isVersionSortMode, versionsInState } from '@/lib/version-order'
import { useWorkspace } from '@/lib/workspace-store'
import { Skeleton } from '@heroui/react/skeleton'
import { LoadingSwap } from '../shared/loading-swap'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { Sidebar as UISidebar, SidebarTrigger } from '@/components/ui/sidebar'
import {
  SidebarContent, SidebarFooter, SidebarGroupAction, SidebarHeader, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarSeparator,
} from '@/components/ui/sidebar-items'
import { useSidebar } from '@/components/ui/sidebar-provider'
import { DeleteVersionDialog } from '../version/delete-version-dialog'
import { TeamSwitcher } from '../team/team-switcher'
import { SidebarDirections } from './sidebar-directions'
import { SidebarMyWorkPod } from './sidebar-my-work-pod'
import { SidebarProjects } from './sidebar-projects'
import { SidebarTeamMenu } from './sidebar-team-menu'
import { SidebarVersionList } from './sidebar-version-list'
import { SidebarVersionSort } from './sidebar-version-sort'
import { useMyWorkSummary } from './use-my-work-summary'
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
  loading = false, versions, requirements = [], versionId, activeDirection = '', view,
  onDashboard, onMyWork, onCollab, onDirection, onNewDirection, onVersion, onNewVersion, onEditVersion, onProjects,
  onSearch, onTeamSection,
}: SidebarProps) {
  const { setOpenMobile } = useSidebar()
  const inbox = usePersonalMessages()
  const dashboard = useRef<HTMLButtonElement>(null)
  const [deletion, setDeletion] = useState<{ version: Version, trigger: HTMLElement | null }>()
  const sortMode = useWorkspace(state => {
    const value = state.data?.versionSortMode ?? 'custom'
    return isVersionSortMode(value) ? value : 'custom'
  })
  const projects = useWorkspace(state => state.data?.projects) ?? []
  const setVersionSortMode = useWorkspace(state => state.setVersionSortMode)
  const [sortError, setSortError] = useState('')
  const activeVersion = view === 'version' || view === 'requirement' ? versionId : 0
  const poolActive = view === 'version' && !versionId
  const projectsActive = view === 'projects' || view === 'project'
  const openVersions = versionsInState(versions, 'open', sortMode)
  const myWorkSummary = useMyWorkSummary(requirements)
  const pending = requirements.filter(item => !item.parentId && item.state !== 'done' && item.state !== 'canceled').length

  function navigate(action: () => void) {
    setOpenMobile(false)
    action()
  }

  const openVersion = (id: number) => navigate(() => onVersion(id))
  const openProjects = () => navigate(onProjects)

  const versionList = () => (
    <>
      {sortError && <p role="alert" className="px-2 py-1 text-xs text-danger">{sortError}</p>}
      <SidebarVersionList versions={versions} requirements={requirements} versionId={activeVersion} mode={sortMode}
        onOpen={openVersion} onEdit={id => navigate(() => onEditVersion(id))}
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
        <SidebarContent className={`${styles.content} ${motion.content}`} data-loading={loading} aria-busy={loading || undefined}>
          <SidebarMyWorkPod
            loading={loading}
            summary={myWorkSummary}
            unread={inbox?.counts.unread}
            isActive={view === 'my-work'}
            onClick={() => onMyWork && navigate(onMyWork)}
          />
          <nav aria-label={t('工作区')} className={cn(styles.workspaceNav, motion.primary)}>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton ref={dashboard} tooltip={t('版本工作台')} isActive={view === 'dashboard'} aria-label={t('版本工作台')}
                  aria-current={view === 'dashboard' ? 'page' : undefined} onClick={() => navigate(onDashboard)}>
                  <LayoutDashboard /><span>{t('版本工作台')}</span>
                  <Tip content={t('进行中版本')} side="right">
                    <span className={styles.counter}>{openVersions.length}</span>
                  </Tip>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={t('需求池')} isActive={poolActive} aria-label={t('需求池')} aria-current={poolActive ? 'page' : undefined}
                  onClick={() => openVersion(0)}>
                  <ListTodo /><span>{t('需求池')}</span>
                  <Tip content={t('未完成主需求')} side="right">
                    <span className={styles.counter}>{pending}</span>
                  </Tip>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarProjects count={projects.length} active={projectsActive} onProjects={openProjects} />
              <SidebarTeamMenu view={view} onSelect={section => navigate(() => onTeamSection(section))} />
              <SidebarMenuItem>
                <SidebarMenuButton className="relative" isActive={view === 'collab'} aria-label={t('协作空间')}
                  tooltip={t('协作空间 · {0} 个活跃', myWorkSummary.activeCollabCount)} aria-current={view === 'collab' ? 'page' : undefined}
                  onClick={() => navigate(onCollab ?? useWorkspace.getState().openCollab)}>
                  <MessagesSquare /><span>{t('协作空间')}</span>
                  {myWorkSummary.activeCollabCount > 0 && <span className={styles.counter}>{myWorkSummary.activeCollabCount}</span>}
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </nav>
          <LoadingSwap className={motion.sections} loading={loading} fallback={
            <div aria-hidden className="px-2">
              {[4, 3].map(count => <div className="mb-3" key={count}>
                <Skeleton animationType="none" style={{ width: '32%', height: 10, marginBlock: 12 }} />
                {[65, 78, 54, 70].slice(0, count).map(w => <div key={w} className="flex h-8 items-center gap-2">
                  <Skeleton animationType="none" style={{ width: 14, height: 14 }} />
                  <Skeleton animationType="none" style={{ width: w + '%', height: 11 }} />
                </div>)}
              </div>)}
            </div>
          }>
            {versionList()}
            <SidebarDirections requirements={requirements} activeDirection={activeDirection} directionActive={view === 'direction'}
              collapsed={false} onSelect={onDirection} onNewDirection={onNewDirection} />
          </LoadingSwap>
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
