'use client'

import { Compass, Pin, Plus } from 'lucide-react'
import {
  deriveBusinessLines,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
  type BusinessLineSummary,
} from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Requirement } from '../../../lib/mygo'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../../ui/sidebar-items'
import { useSidebar } from '../../ui/sidebar-provider'
import { DirectionDot } from '../shared/direction-badge'

export function SidebarDirections({
  requirements,
  activeDirection,
  directionActive,
  onSelect,
  onNewDirection,
}: {
  requirements: Requirement[]
  activeDirection: string
  directionActive: boolean
  onSelect: (direction: string) => void
  onNewDirection: () => void
}) {
  const { setOpenMobile } = useSidebar()
  const catalog = useBusinessLines(state => state.catalog)
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')
  const { lines, unassignedCount } = deriveBusinessLines(requirements, catalog)

  function openLine(name: string): void {
    setOpenMobile(false)
    onSelect(name)
  }

  return (
    <SidebarGroup className="py-1.5">
      <SidebarGroupLabel className="font-medium">业务线</SidebarGroupLabel>
      {canManage && <SidebarGroupAction title="新建业务线" aria-label="新建业务线" onClick={() => {
        setOpenMobile(false)
        onNewDirection()
      }}>
        <Plus />
      </SidebarGroupAction>}
      <SidebarGroupContent>
        {lines.length > 0 || unassignedCount > 0 ? (
          <SidebarMenu className="gap-0.5">
            {lines.map((line: BusinessLineSummary) => {
              const active = directionActive && activeDirection === line.name
              const metric = line.open > 0 ? line.open : line.total
              return (
                <SidebarMenuItem key={line.id ?? line.name}>
                  <SidebarMenuButton
                    isActive={active}
                    tooltip={`${line.name} · ${line.open} 进行中 / 共 ${line.total}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => openLine(line.name)}
                  >
                    <DirectionDot direction={line.name} toneId={line.tone} />
                    <span className="min-w-0 flex-1 truncate">{line.name}</span>
                    {line.archivedAt && <span className="shrink-0 text-[11px] text-muted">已归档</span>}
                    {line.pinned && <Pin aria-hidden="true" className="size-2.5 shrink-0 text-muted opacity-70" />}
                    {metric > 0 && (
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">{metric}</span>
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )
            })}
            {unassignedCount > 0 && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={directionActive && activeDirection === UNASSIGNED_DIRECTION}
                  tooltip={`未归属业务线的需求 (${unassignedCount})`}
                  aria-current={directionActive && activeDirection === UNASSIGNED_DIRECTION ? 'page' : undefined}
                  onClick={() => openLine(UNASSIGNED_DIRECTION)}
                >
                  <Compass aria-hidden="true" className="text-muted" />
                  <span className="min-w-0 flex-1 truncate text-muted">未归属</span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">{unassignedCount}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}
          </SidebarMenu>
        ) : canManage ? (
          <button
            type="button"
            onClick={() => {
              setOpenMobile(false)
              onNewDirection()
            }}
            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-start text-xs text-muted transition-colors hover:bg-default/50 hover:text-foreground"
          >
            <Compass aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">新建业务线归拢跨版本需求</span>
          </button>
        ) : <span className="px-2 text-xs text-muted">暂无业务线</span>}
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
