'use client'

import { t } from '../../../lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Bot, Check, ChevronRight, Component, GitFork, Network, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamView, View } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { useSidebarCollapsible } from '../../ui/sidebar'
import { SidebarMenuButton, SidebarMenuItem } from '../../ui/sidebar-items'
import { useSidebar } from '../../ui/sidebar-provider'
import { Tooltip, TooltipContent } from '../../ui/tooltip'
import { findCurrentUserActor } from '../team/squad-actor-picker'
import styles from './sidebar.module.scss'

const TEAM_SECTIONS: { view: TeamView, label: string, icon: typeof Users }[] = [
  { view: 'team-squads', label: t('小团队'), icon: Component },
  { view: 'team-members', label: t('成员'), icon: Users },
  { view: 'team-bots', label: t('Bot 机器'), icon: Bot },
  { view: 'team-workflow', label: t('编排流'), icon: GitFork },
]

function isTeamView(view?: View): view is TeamView {
  return view === 'team-squads' || view === 'team-members' || view === 'team-bots' || view === 'team-workflow'
}

export function SidebarTeamMenu({ view, onSelect }: {
  view?: View
  onSelect: (section: TeamView) => void
}) {
  const { isMobile, state: sidebarState } = useSidebar()
  const collapsible = useSidebarCollapsible()
  const { user, teams, activeTeamId, actors, squads, workflows } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId)
  const isAdmin = isTeamAdminRole(activeTeam?.role)
  const myActor = findCurrentUserActor(actors, user?.id)
  const visibleSquadCount = isAdmin
    ? squads.length
    : (myActor ? squads.filter(s => s.actorIds.includes(myActor.id)).length : 0)
  const activeTeamView = isTeamView(view)
  const [expanded, setExpanded] = useState(activeTeamView)

  useEffect(() => {
    if (activeTeamView) setExpanded(true)
  }, [activeTeamView])

  const counts: Record<TeamView, number> = {
    'team-squads': visibleSquadCount,
    'team-members': actors.filter(a => a.kind === 'human').length,
    'team-bots': actors.filter(a => a.kind === 'bot').length,
    'team-workflow': workflows.length,
  }

  if (!isMobile && sidebarState === 'collapsed' && collapsible === 'icon') {
    return (
      <SidebarMenuItem>
        <Dropdown>
          <Tooltip>
            <Button
              type="button"
              variant={activeTeamView ? 'secondary' : 'ghost'}
              size="icon-sm"
              data-slot="sidebar-menu-button"
              data-active={activeTeamView}
              aria-label={t('组织与 Bot')}
              className="justify-center [&>svg]:size-4"
            >
              <Network aria-hidden="true" />
            </Button>
            <TooltipContent side="right">{t('组织与 Bot')}</TooltipContent>
          </Tooltip>
          <Dropdown.Popover
            placement="right top"
            className="z-50"
            UNSTABLE_portalContainer={typeof document === 'undefined' ? undefined : document.body}
          >
            <Dropdown.Menu
              aria-label={t('组织与 Bot 子菜单')}
              selectionMode="single"
              selectedKeys={activeTeamView ? [view] : []}
              onAction={key => onSelect(String(key) as TeamView)}
            >
              <Dropdown.Section>
                {TEAM_SECTIONS.map(item => {
                  const Icon = item.icon
                  return (
                    <Dropdown.Item key={item.view} id={item.view} textValue={item.label}>
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-2">
                          <Icon aria-hidden="true" className="size-3.5 text-muted" />
                          <span>{item.label}</span>
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-muted">{counts[item.view]}</span>
                      </span>
                      <Dropdown.ItemIndicator>
                        {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
                      </Dropdown.ItemIndicator>
                    </Dropdown.Item>
                  )
                })}
              </Dropdown.Section>
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </SidebarMenuItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={!expanded && activeTeamView}
        aria-expanded={expanded}
        aria-controls="sidebar-team-submenu"
        onClick={() => setExpanded(prev => !prev)}
      >
        <Network aria-hidden="true" />
        <span className="flex-1 text-start">{t('组织与 Bot')}</span>
        <ChevronRight
          aria-hidden="true"
          className={cn('rm-chevron size-3.5 shrink-0 text-muted transition-transform', expanded && 'rotate-90')}
        />
      </SidebarMenuButton>

      <div
        id="sidebar-team-submenu"
        data-open={expanded}
        aria-hidden={!expanded}
        inert={!expanded}
        className={styles.teamSubmenu}
      >
        <div className={styles.teamSubmenuInner}>
          <ul role="list" className={styles.teamSubmenuRail}>
            {TEAM_SECTIONS.map((item, index) => {
              const Icon = item.icon
              const active = view === item.view
              return (
                <li key={item.view} style={{ '--rm-stagger': `${index * 30}ms` } as React.CSSProperties}>
                  <Button
                    type="button"
                    size="sm"
                    variant={active ? 'secondary' : 'ghost'}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelect(item.view)}
                    className={cn(
                      styles.teamSubmenuItem,
                      'h-8 w-full justify-between gap-2 px-2.5 text-xs font-normal',
                      active ? 'font-medium text-foreground' : 'text-muted hover:text-foreground',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                      {counts[item.view]}
                    </span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </SidebarMenuItem>
  )
}
