'use client'

import { t } from '../../../lib/i18n'
import { Compass, Pin, Plus } from 'lucide-react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
} from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Requirement } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { SidebarGroupAction, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '../../ui/sidebar-items'
import { useSidebar } from '../../ui/sidebar-provider'
import { DirectionDot } from '../shared/direction-badge'
import { SidebarSection } from './sidebar-section'

export function SidebarDirections({
  requirements,
  activeDirection,
  directionActive,
  onSelect,
  onNewDirection,
  collapsed,
  activity,
}: {
  requirements: Requirement[]
  activeDirection: string
  directionActive: boolean
  onSelect: (direction: string) => void
  onNewDirection: () => void
  collapsed?: boolean
  activity?: Map<string, number[]>
}) {
  const { setOpenMobile } = useSidebar()
  const catalog = useBusinessLines(state => state.catalog)
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')
  const { lines, unassignedCount } = deriveBusinessLines(requirements, catalog)
  const unassignedOpen = unassignedCount ? requirements.filter(item =>
    !item.parentId && !normalizeDirectionName(item.direction) && item.state !== 'done' && item.state !== 'canceled').length : 0

  function openLine(name: string): void {
    setOpenMobile(false)
    onSelect(name)
  }

  function createLine(): void {
    setOpenMobile(false)
    onNewDirection()
  }

  return (
    <SidebarSection label={activity ? t('业务线 · 未完成') : t('业务线')} active={directionActive ? activeDirection : ''} collapsed={collapsed}
      actions={canManage && <SidebarGroupAction title={t('新建业务线')} aria-label={t('新建业务线')} onClick={createLine}><Plus /></SidebarGroupAction>}>
      {lines.length > 0 || unassignedCount > 0 ? (
        <SidebarMenu className="gap-0.5">
          {lines.map(line => {
            const active = directionActive && activeDirection === line.name
            return (
              <SidebarMenuItem key={line.id ?? line.name}>
                <SidebarMenuButton isActive={active} aria-current={active ? 'page' : undefined}
                  onClick={() => openLine(line.name)}>
                  <DirectionDot direction={line.name} toneId={line.tone} className="mx-0.5" />
                  <span className="min-w-0 flex-1 truncate text-start" title={line.name}>{line.name}</span>
                  {line.archivedAt && <span className="shrink-0 text-[11px] text-muted">{t('已归档')}</span>}
                  {line.pinned && <Pin aria-hidden="true" className="size-2.5! shrink-0 text-muted opacity-70" />}
                  {activity && <UpdateSparkline counts={activity.get(line.name)} />}
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted"
                    title={t('{0} 项未完成，共 {1} 项', line.open, line.total)}>{line.open}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
          {unassignedCount > 0 && (
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={directionActive && activeDirection === UNASSIGNED_DIRECTION}
                aria-current={directionActive && activeDirection === UNASSIGNED_DIRECTION ? 'page' : undefined}
                onClick={() => openLine(UNASSIGNED_DIRECTION)}
              >
                <Compass aria-hidden="true" className="text-muted" />
                <span className="min-w-0 flex-1 truncate text-start text-muted">{t('未归属')}</span>
                {activity && <UpdateSparkline counts={activity.get(UNASSIGNED_DIRECTION)} />}
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted"
                  title={t('{0} 项未完成，共 {1} 项', unassignedOpen, unassignedCount)}>{unassignedOpen}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      ) : canManage ? (
        <Button variant="ghost" type="button" size="sm" onClick={createLine}
          className="w-full justify-start gap-1.5 px-2 text-xs font-normal text-muted">
          <Compass aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{t('新建业务线归拢跨版本需求')}</span>
        </Button>
      ) : <span className="px-2 text-xs text-muted">{t('暂无业务线')}</span>}
    </SidebarSection>
  )
}

function UpdateSparkline({ counts = [0, 0, 0, 0, 0, 0, 0] }: { counts?: number[] }) {
  const peak = Math.max(...counts, 1)
  const label = t('未完成主需求按最后更新日统计，近 7 天依次为 {0} 条', counts.join('、'))
  return (
    <span className="inline-flex shrink-0 text-accent-soft-foreground" title={label}>
      <svg className="h-4.5! w-13.5!" width="54" height="18" viewBox="0 0 56 18" role="img" aria-label={label}>
        <polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"
          opacity={counts.some(Boolean) ? 0.85 : 0.35}
          points={counts.map((value, index) => `${index * 9 + 1},${15 - value * 12 / peak}`).join(' ')} />
      </svg>
    </span>
  )
}
