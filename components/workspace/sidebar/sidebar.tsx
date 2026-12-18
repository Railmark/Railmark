'use client'

import { useRef, useState } from 'react'
import { ListTodo, FolderGit2, LayoutDashboard, Plus } from 'lucide-react'
import type { Requirement, Version } from '../../../lib/mygo'
import type { TeamView, View } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { isVersionSortMode } from '../../../lib/version-order'
import type { VersionSortMode } from '../../../lib/version-order'
import { useWorkspace } from '../../../lib/workspace-store'
import { Sidebar as UISidebar, SidebarTrigger } from '../../ui/sidebar'
import {
  SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupActions, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarSeparator,
} from '../../ui/sidebar-items'
import { useSidebar } from '../../ui/sidebar-provider'

import { DeleteVersionDialog } from '../version/delete-version-dialog'
import { TeamSwitcher } from '../team/team-switcher'
import { SidebarDirections } from './sidebar-directions'
import { SidebarTeamMenu } from './sidebar-team-menu'
import { SidebarVersionList } from './sidebar-version-list'
import { SidebarVersionSort } from './sidebar-version-sort'
import sidebarStyles from './sidebar.module.scss'

interface SidebarProps {
  versions: Version[]
  requirements?: Requirement[]
  versionId: number
  activeDirection?: string
  view?: View
  onDashboard: () => void
  onDirection: (direction: string) => void
  onNewDirection: () => void
  onVersion: (id: number) => void
  onNewVersion: () => void
  onEditVersion: (id: number) => void
  onProjects: () => void
  onTeamSection: (section: TeamView) => void
}

export function Sidebar({
  versions, requirements = [], versionId, activeDirection = '', view,
  onDashboard, onDirection, onNewDirection, onVersion, onNewVersion, onEditVersion, onProjects, onTeamSection,
}: SidebarProps) {
  const { isMobile, setOpenMobile } = useSidebar()
  const dashboard = useRef<HTMLButtonElement>(null)
  const collapseByKey = useRef(false)
  const [deletion, setDeletion] = useState<{ version: Version, trigger: HTMLElement | null }>()
  const sortMode = useWorkspace(state => {
    const value = state.data?.versionSortMode ?? 'custom'
    return isVersionSortMode(value) ? value : 'custom'
  })
  const setVersionSortMode = useWorkspace(state => state.setVersionSortMode)
  const [sortError, setSortError] = useState('')
  const versionView = view === 'version' || view === 'requirement'
  const workspaceActive = view === 'dashboard'
  const projectsActive = view === 'projects' || view === 'project'

  function openVersion(id: number): void {
    setOpenMobile(false)
    onVersion(id)
  }

  return (
    <>
      <UISidebar variant="inset" collapsible="offcanvas" aria-label="工作区导航" className={`${sidebarStyles.sidebarChrome} absolute h-full`}>
        <SidebarHeader className="shrink-0 gap-1.5 px-2.5 pt-0 pb-2">
          {!isMobile ? (
            <div className={sidebarStyles.sidebarTitlebar}>
              <span className={sidebarStyles.sidebarBrand}>Railmark</span>
              <SidebarTrigger
                id="sidebar-collapse-trigger"
                aria-label="收起侧栏"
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
                className={sidebarStyles.sidebarCollapseBtn}
              />
            </div>
          ) : (
            <div className="flex h-11 items-center px-1 font-semibold tracking-tight select-none">Railmark</div>
          )}
          <SidebarGroup className="p-0">
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                <SidebarMenuItem>
                  <SidebarMenuButton ref={dashboard} isActive={workspaceActive} tooltip="版本工作台" aria-current={view === 'dashboard' ? 'page' : undefined}
                    onClick={() => { setOpenMobile(false); onDashboard() }}>
                    <LayoutDashboard /><span>版本工作台</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={view === 'version' && !versionId} tooltip="需求池" onClick={() => openVersion(0)}>
                    <ListTodo /><span>需求池</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={projectsActive} tooltip="本地项目" aria-current={projectsActive ? 'page' : undefined}
                    onClick={() => { setOpenMobile(false); onProjects() }}>
                    <FolderGit2 /><span>本地项目</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarTeamMenu view={view} onSelect={section => { setOpenMobile(false); onTeamSection(section) }} />
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarHeader>
        <SidebarSeparator />
        <SidebarContent className={view === 'dashboard' ? 'gap-1 overscroll-none' : 'overscroll-none'}>
          <SidebarDirections
            requirements={requirements}
            activeDirection={activeDirection}
            directionActive={view === 'direction'}
            onSelect={onDirection}
            onNewDirection={onNewDirection}
          />
          <SidebarSeparator />
          <SidebarGroup>
            <SidebarGroupLabel className="font-medium">版本</SidebarGroupLabel>
            <SidebarGroupActions>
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
              <SidebarGroupAction title="新建版本" aria-label="新建版本"
                onClick={() => { setOpenMobile(false); onNewVersion() }}>
                <Plus />
              </SidebarGroupAction>
            </SidebarGroupActions>
            <SidebarGroupContent>
              {sortError && <p role="alert" className="px-2 py-1 text-xs text-danger">{sortError}</p>}
              {!versions.length && (
                <p className="px-2 py-2 text-xs text-muted">暂无版本，点右侧 + 新建</p>
              )}
              {!!versions.length && (
                <SidebarVersionList versions={versions} requirements={requirements} versionId={versionView ? versionId : 0} mode={sortMode}
                  onOpen={openVersion}
                  onEdit={id => { setOpenMobile(false); onEditVersion(id) }}
                  onDelete={(version, trigger) => setDeletion({ version, trigger })} />
              )}
            </SidebarGroupContent>
          </SidebarGroup>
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
