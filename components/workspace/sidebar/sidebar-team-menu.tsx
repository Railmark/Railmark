'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Bot, Check, ChevronRight, GitFork, Network, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamView, View } from '@/lib/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useSidebarCollapsible } from '@/components/ui/sidebar'
import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar-items'
import { useSidebar } from '@/components/ui/sidebar-provider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import styles from './sidebar.module.scss'

type TeamMenuView = Exclude<TeamView, 'team-members' | 'team-staffing'>

const TEAM_SECTIONS: { view: TeamMenuView, label: string, icon: typeof Users }[] = [
  { view: 'team-squads', get label() { return t('团队与成员') }, icon: Users },
  { view: 'team-bots', get label() { return t('Bot 机器') }, icon: Bot },
  { view: 'team-workflow', get label() { return t('编排流') }, icon: GitFork },
]

function isTeamView(view?: View): view is TeamView {
  return view === 'team-squads' || view === 'team-members' || view === 'team-staffing' || view === 'team-bots' || view === 'team-workflow'
}

export function SidebarTeamMenu({ view, onSelect }: {
  view?: View
  onSelect: (section: TeamView) => void
}) {
  const { isMobile, state: sidebarState } = useSidebar()
  const collapsible = useSidebarCollapsible()
  const { actors, workflows } = useTeamStore()
  const menuView = view === 'team-members' || view === 'team-staffing' ? 'team-squads' : view
  const activeTeamView = isTeamView(view)
  const [expanded, setExpanded] = useState(activeTeamView)

  useEffect(() => {
    if (activeTeamView) setExpanded(true)
  }, [activeTeamView])

  const counts: Partial<Record<TeamMenuView, number>> = {
    'team-bots': actors.filter(a => a.kind === 'bot').length,
    'team-workflow': workflows.length,
  }

  if (!isMobile && sidebarState === 'collapsed' && collapsible === 'icon') {
    return (
      <SidebarMenuItem>
        <Dropdown>
          <Tooltip>
            <TooltipTrigger asChild>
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
            </TooltipTrigger>
            <TooltipContent side="right">{t('组织与 Bot')}</TooltipContent>
          </Tooltip>
          <Dropdown.Popover
            placement="right top"
            className="z-50"
            UNSTABLE_portalContainer={typeof document === 'undefined' ? undefined : document.body}
          >
            <Dropdown.Menu render={renderScrollViewport}
              aria-label={t('组织与 Bot 子菜单')}
              selectionMode="single"
              selectedKeys={activeTeamView && menuView ? [menuView] : []}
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
        data-child-active={(!expanded && activeTeamView) || undefined}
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
        style={{ '--submenu-items': TEAM_SECTIONS.length } as React.CSSProperties}
        className={styles.teamSubmenu}
      >
        <ul role="list" className={styles.teamSubmenuRail}>
          {TEAM_SECTIONS.map((item, index) => {
            const Icon = item.icon
            const active = menuView === item.view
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
    </SidebarMenuItem>
  )
}
