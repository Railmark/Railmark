'use client'

import { useRef, useState } from 'react'
import { FolderGit2, LayoutDashboard, Plus } from 'lucide-react'
import type { Version } from '../../../lib/mygo'
import type { TeamView, View } from '../../../lib/types'
import { readableError } from '../../../lib/utils'
import { isVersionSortMode } from '../../../lib/version-order'
import type { VersionSortMode } from '../../../lib/version-order'
import { useWorkspace } from '../../../lib/workspace-store'
import { Sidebar as UISidebar } from '../../ui/sidebar'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import {
  SidebarContent, SidebarGroup, SidebarGroupAction, SidebarGroupActions, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarSeparator,
} from '../../ui/sidebar-items'
import { useSidebar } from '../../ui/sidebar-provider'

import { DeleteVersionDialog } from '../version/delete-version-dialog'
import { TeamSwitcher } from '../team/team-switcher'
import { SidebarTeamMenu } from './sidebar-team-menu'
import { SidebarVersionList } from './sidebar-version-list'
import { SidebarVersionSort } from './sidebar-version-sort'
import styles from '../shell/shell.module.scss'
import sidebarStyles from './sidebar.module.scss'

interface SidebarProps {
  versions: Version[]
  versionId: number
  view?: View
  onDashboard: () => void
  onVersion: (id: number) => void
  onNewVersion: () => void
  onEditVersion: (id: number) => void
  onProjects: () => void
  onTeamSection: (section: TeamView) => void
}

export function Sidebar({ versions, versionId, view, onDashboard, onVersion, onNewVersion, onEditVersion, onProjects, onTeamSection }: SidebarProps) {
  const { isMobile, setOpenMobile, state: sidebarState } = useSidebar()
  const dashboard = useRef<HTMLButtonElement>(null)
  const [deletion, setDeletion] = useState<{ version: Version, trigger: HTMLElement | null }>()
  const sortMode = useWorkspace(state => {
    const value = state.data?.versionSortMode ?? 'custom'
    return isVersionSortMode(value) ? value : 'custom'
  })
  const setVersionSortMode = useWorkspace(state => state.setVersionSortMode)
  const [sortError, setSortError] = useState('')
  const versionView = view === 'version' || view === 'requirement'
  const workspaceActive = view === 'dashboard' || (versionView && !isMobile && sidebarState === 'collapsed')
  const projectsActive = view === 'projects' || view === 'project'

  function openVersion(id: number): void {
    setOpenMobile(false)
    onVersion(id)
  }

  return (
    <>
      <UISidebar collapsible="icon" aria-label="工作区导航" className={`${styles.island} ${sidebarStyles.sidebarIsland} absolute h-full`}>
        <SidebarHeader className="shrink-0">
          <TeamSwitcher />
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
        <SidebarContent className="overscroll-none">
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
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
                <Card variant="secondary" className="mx-1 items-start gap-1.5 p-3 shadow-none">
                  <p className="text-xs font-medium text-foreground">暂无版本</p>
                  <p className="text-xs text-muted">创建版本后即可拆解需求与追踪分支。</p>
                  <Button type="button" size="xs" variant="ghost" className="-ms-2 mt-0.5 text-foreground"
                    onClick={() => { setOpenMobile(false); onNewVersion() }}>
                    <Plus aria-hidden="true" className="size-3.5" />新建版本
                  </Button>
                </Card>
              )}
              {!!versions.length && (
                <SidebarVersionList versions={versions} versionId={versionView ? versionId : 0} mode={sortMode}
                  onOpen={openVersion}
                  onEdit={id => { setOpenMobile(false); onEditVersion(id) }}
                  onDelete={(version, trigger) => setDeletion({ version, trigger })} />
              )}
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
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
