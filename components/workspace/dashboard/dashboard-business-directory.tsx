'use client'

import { Chip } from '@heroui/react/chip'
import { ListBox } from '@heroui/react/list-box'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { Compass, Layers, Plus } from 'lucide-react'
import {
  BUSINESS_LINE_TONES,
  UNASSIGNED_DIRECTION,
  type BusinessLineSummary,
} from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { DirectionDot } from '../shared/direction-badge'
import styles from './dashboard.module.scss'

export type DashboardHealthFilter = 'all' | 'open' | 'attention' | 'released'

interface DashboardBusinessDirectoryProps {
  lines: BusinessLineSummary[]
  unassignedCount: number
  totalReqCount: number
  openVersionCount: number
  scopedVersionCount: number
  attentionCount: number
  releasedCount: number
  activeDirection: string
  healthFilter: DashboardHealthFilter
  onSelectDirection: (direction: string) => void
  onSelectHealth: (health: DashboardHealthFilter) => void
  onCreateDirection?: () => void
}

export function DashboardBusinessDirectory({
  lines,
  unassignedCount,
  totalReqCount,
  openVersionCount,
  scopedVersionCount,
  attentionCount,
  releasedCount,
  activeDirection,
  healthFilter,
  onSelectDirection,
  onSelectHealth,
  onCreateDirection,
}: DashboardBusinessDirectoryProps) {
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')

  return (
    <aside aria-label="业务线目录与版本健康概览" className={cn(styles.colStack, styles.leftRail)}>
      <Card variant="default" className="gap-2 border border-border-subtle bg-[var(--surface-lane)] p-2.5 shadow-none">
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <h2 id="dashboard-biz-dir" className="text-xs font-semibold tracking-tight text-foreground">业务线目录</h2>
          {canManage && onCreateDirection && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="h-6 px-1.5 text-[11.5px] text-accent-soft-foreground hover:text-foreground"
              onClick={onCreateDirection}
            >
              <Plus aria-hidden="true" className="size-3" />新建
            </Button>
          )}
        </div>

        <ScrollShadow orientation="vertical" className={styles.dirScroll}>
          <ListBox
            aria-label="按业务线筛选"
            selectionMode="single"
            selectedKeys={[activeDirection]}
            className="workspace-list w-full min-w-0 gap-1 bg-transparent p-0"
            onSelectionChange={keys => {
              if (keys === 'all') return
              const picked = [...keys][0]
              onSelectDirection(picked ? String(picked) : 'all')
            }}
          >
            <ListBox.Item
              id="all"
              textValue="全部业务总览"
              className="flex-col items-stretch gap-1 rounded-lg px-2.5 py-2 data-[selected=true]:bg-surface data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--accent)]"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
                  <Layers aria-hidden="true" className="size-3.5 shrink-0 text-accent" />
                  <span className="truncate">全部业务总览</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">{totalReqCount}</span>
              </div>
              <span className="text-[11px] text-muted">
                {lines.length} 条业务线 · {openVersionCount} 个活跃版本
              </span>
            </ListBox.Item>

            {lines.map(line => {
              const pct = line.total > 0 ? Math.min(100, Math.round((line.done / line.total) * 100)) : 0
              const tone = BUSINESS_LINE_TONES[line.tone]
              return (
                <ListBox.Item
                  key={line.id ?? line.name}
                  id={line.name}
                  textValue={line.name}
                  className="flex-col items-stretch gap-1 rounded-lg px-2.5 py-2 data-[selected=true]:bg-surface data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--accent)]"
                >
                  <div className="flex w-full items-center justify-between gap-2" title={line.name}>
                    <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
                      <DirectionDot direction={line.name} toneId={line.tone} />
                      <span className="truncate">{line.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                      {line.done}/{line.total}
                    </span>
                  </div>
                  <span className="text-[11px] text-muted">
                    {line.versionIds.length} 个关联版本 · {line.projectIds.length} 仓库
                  </span>
                  <div className={styles.dirBar} aria-hidden="true">
                    <span style={{ width: `${pct}%`, backgroundColor: tone.dot }} />
                  </div>
                </ListBox.Item>
              )
            })}

            {unassignedCount > 0 && (
              <ListBox.Item
                id={UNASSIGNED_DIRECTION}
                textValue="未归属业务线"
                className="flex-col items-stretch gap-1 rounded-lg px-2.5 py-2 data-[selected=true]:bg-surface data-[selected=true]:shadow-[inset_0_0_0_1.5px_var(--accent)]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-muted">
                    <Compass aria-hidden="true" className="size-3.5 shrink-0" />
                    <span className="truncate">未归属业务线</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">{unassignedCount}</span>
                </div>
                <span className="text-[11px] text-muted">待整理归入具体业务线</span>
              </ListBox.Item>
            )}
          </ListBox>
        </ScrollShadow>

        {lines.length === 0 && unassignedCount === 0 && (
          <div className="rounded-lg border border-dashed border-border bg-surface px-3 py-3 text-start">
            <p className="text-xs font-medium text-foreground">暂未建立业务线</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
              创建业务线后，可跨版本归拢研发需求与进度。
            </p>
            {canManage && onCreateDirection && (
              <Button type="button" size="xs" variant="outline" className="mt-2" onClick={onCreateDirection}>
                <Plus aria-hidden="true" className="size-3" />新建业务线
              </Button>
            )}
          </div>
        )}
      </Card>

      <Card variant="default" className="gap-2 border border-border-subtle bg-[var(--surface-lane)] p-2.5 shadow-none">
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <h2 id="dashboard-health" className="text-xs font-semibold tracking-tight text-foreground">版本健康概览</h2>
          <div className="flex items-center gap-1.5">
            {healthFilter !== 'all' && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-5 px-1.5 text-[11px] text-muted hover:text-foreground"
                onClick={() => onSelectHealth('all')}
              >
                重置
              </Button>
            )}
            <span className="font-mono text-[11px] tabular-nums text-muted">{scopedVersionCount}</span>
          </div>
        </div>

        <Card variant="default" className="gap-0 border border-border p-1 shadow-[var(--surface-shadow)]">
          <ListBox
            aria-label="按版本健康筛选"
            selectionMode="single"
            selectedKeys={healthFilter === 'all' ? [] : [healthFilter]}
            className="workspace-list w-full min-w-0 gap-0.5 bg-transparent p-0"
            onSelectionChange={keys => {
              if (keys === 'all') return
              const picked = [...keys][0]
              onSelectHealth(picked ? (String(picked) as DashboardHealthFilter) : 'all')
            }}
          >
            <ListBox.Item
              id="open"
              textValue="进行中版本"
              className="min-h-8 justify-between rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-accent-soft data-[selected=true]:font-medium data-[selected=true]:text-accent-soft-foreground"
            >
              <span>进行中版本</span>
              <span className="font-mono text-[11.5px] tabular-nums text-muted">{openVersionCount}</span>
            </ListBox.Item>
            <ListBox.Item
              id="attention"
              textValue="需关注风险"
              className="min-h-8 justify-between rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-accent-soft data-[selected=true]:font-medium data-[selected=true]:text-accent-soft-foreground"
            >
              <span>需关注风险</span>
              {attentionCount > 0 ? (
                <Chip size="sm" variant="soft" color="warning">
                  <Chip.Label className="font-mono text-[11px] tabular-nums">{attentionCount} 项</Chip.Label>
                </Chip>
              ) : (
                <span className="font-mono text-[11.5px] tabular-nums text-muted">0</span>
              )}
            </ListBox.Item>
            <ListBox.Item
              id="released"
              textValue="已归档发布"
              className="min-h-8 justify-between rounded-md px-2 py-1.5 text-xs data-[selected=true]:bg-accent-soft data-[selected=true]:font-medium data-[selected=true]:text-accent-soft-foreground"
            >
              <span>已归档发布</span>
              <span className="font-mono text-[11.5px] tabular-nums text-muted">{releasedCount}</span>
            </ListBox.Item>
          </ListBox>
        </Card>
      </Card>
    </aside>
  )
}
