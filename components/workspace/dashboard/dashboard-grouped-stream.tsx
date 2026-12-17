'use client'

import { Chip } from '@heroui/react/chip'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  BUSINESS_LINE_TONES,
  UNASSIGNED_DIRECTION,
  normalizeDirectionName,
  type BusinessLineSummary,
} from '../../../lib/business-lines'
import { priorityRank, VERSION_HEALTHS } from '../../../lib/constants'
import type { Requirement, Version } from '../../../lib/mygo'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph, Status, VersionStatus } from '../shared/status'
import streamStyles from './dashboard-stream.module.scss'

interface DashboardGroupedStreamProps {
  versions: Version[]
  requirements: Requirement[]
  businessLines: BusinessLineSummary[]
  activeDirection: string
  streamTabs?: ReactNode
  onVersion: (id: number) => void
  onDirection?: (direction: string) => void
  onRequirement?: (requirement: Requirement) => void
  onSwitchTimeline: () => void
  onResetFilter: () => void
}

interface GroupedBlock {
  key: string
  label: string
  dotColor?: string
  versions: Array<{ version: Version, items: Requirement[], total: number, done: number }>
  reqCount: number
}

function sortRequirements(items: Requirement[]): Requirement[] {
  return [...items].sort((a, b) =>
    Number(a.state === 'done' || a.state === 'canceled') - Number(b.state === 'done' || b.state === 'canceled')
    || priorityRank(a.priority) - priorityRank(b.priority)
    || a.sortOrder - b.sortOrder
    || a.id - b.id,
  )
}

export function DashboardGroupedStream({
  versions, requirements, businessLines, activeDirection, streamTabs,
  onVersion, onDirection, onRequirement, onSwitchTimeline, onResetFilter,
}: DashboardGroupedStreamProps) {
  const topReqs = topLevelRequirements(requirements)
  const lineByName = new Map(businessLines.map(line => [line.name, line]))
  const orderNames = activeDirection === 'all'
    ? businessLines.map(line => line.name)
    : activeDirection === UNASSIGNED_DIRECTION ? [] : [activeDirection]

  const blocks: GroupedBlock[] = []
  for (const name of orderNames) {
    const lineVersions = versions
      .map(version => {
        const items = sortRequirements(topReqs.filter(req => req.versionId === version.id && normalizeDirectionName(req.direction) === name))
        return { version, items, total: items.length, done: items.filter(item => item.state === 'done').length }
      })
      .filter(entry => entry.items.length > 0)
    if (lineVersions.length === 0) continue
    const summary = lineByName.get(name)
    blocks.push({
      key: name,
      label: name,
      dotColor: summary ? BUSINESS_LINE_TONES[summary.tone].dot : undefined,
      versions: lineVersions,
      reqCount: lineVersions.reduce((sum, entry) => sum + entry.total, 0),
    })
  }

  if (activeDirection === 'all' || activeDirection === UNASSIGNED_DIRECTION) {
    const unassignedVersions = versions
      .map(version => {
        const items = sortRequirements(topReqs.filter(req => req.versionId === version.id && !normalizeDirectionName(req.direction)))
        return { version, items, total: items.length, done: items.filter(item => item.state === 'done').length }
      })
      .filter(entry => entry.items.length > 0)
    if (unassignedVersions.length > 0) {
      blocks.push({
        key: UNASSIGNED_DIRECTION,
        label: '未归属业务线',
        versions: unassignedVersions,
        reqCount: unassignedVersions.reduce((sum, entry) => sum + entry.total, 0),
      })
    }
  }

  return (
    <Card variant="default" className="gap-2.5 border border-border-subtle bg-[var(--surface-lane)] p-2.5 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id="dashboard-grouped-stream" className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight text-foreground">
            <span>按业务分组交付</span>
            <span aria-hidden="true" className="opacity-50">·</span>
            <span className="font-mono tabular-nums text-muted">{blocks.length} 条业务线</span>
          </h2>
          <span className="hidden text-[11.5px] text-muted xl:inline">业务 → 版本 → 需求流</span>
        </div>
        {streamTabs}
      </div>

      {blocks.length === 0 ? (
        <div className={streamStyles.filterEmptyBox}>
          <p className="text-sm font-medium text-foreground">当前筛选下暂无关联业务需求</p>
          <p className="mt-1 text-xs text-muted">
            部分版本可能尚未创建带业务线归属的需求，可重置筛选或切回按版本时间线查看空版本。
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button type="button" size="xs" variant="outline" onClick={onResetFilter}>重置筛选</Button>
            <Button type="button" size="xs" variant="ghost" onClick={onSwitchTimeline}>切回按版本时间线</Button>
          </div>
        </div>
      ) : (
        <div className="rm-enter flex flex-col gap-3">
          {blocks.map(block => (
            <div key={block.key} className={streamStyles.groupedBox}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <DirectionDot direction={block.key} />
                  <h3 className="truncate text-[13px] font-semibold text-foreground">{block.label}</h3>
                  <span className="shrink-0 text-[11.5px] tabular-nums text-muted">
                    {block.versions.length} 个版本 · {block.reqCount} 项需求
                  </span>
                </div>
                {onDirection && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="h-6 px-2 text-[11.5px] text-muted hover:text-foreground"
                    onClick={() => onDirection(block.key)}
                  >
                    进入业务页面 <ArrowRight aria-hidden="true" className="size-3" />
                  </Button>
                )}
              </div>

              <div
                className={streamStyles.verStack}
                style={block.dotColor ? { borderInlineStartColor: block.dotColor } : undefined}
              >
                {block.versions.map(({ version, items, total, done }) => {
                  const healthLabel = version.health && version.health !== 'on_track'
                    ? VERSION_HEALTHS.find(item => item.id === version.health)?.label
                    : undefined
                  const preview = items.slice(0, 4)
                  return (
                    <Card key={`${block.key}-${version.id}`} variant="default" className="gap-0 border border-border p-3 shadow-[var(--surface-shadow)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <button type="button" className={streamStyles.timelineTitleBtn} onClick={() => onVersion(version.id)}>
                            <span className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">{version.name}</span>
                            <ArrowRight aria-hidden="true" className={`size-3.5 shrink-0 text-muted ${streamStyles.timelineArrow}`} />
                          </button>
                          <VersionStatus state={version.state} />
                          {healthLabel && (
                            <Chip size="sm" variant="soft" color={version.health === 'off_track' ? 'danger' : 'warning'}>
                              <Chip.Label className="text-[11px]">{healthLabel}</Chip.Label>
                            </Chip>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11.5px] tabular-nums text-muted">
                          <span>{version.releaseDate || '未安排日期'}</span>
                          <span>{done} / {total}</span>
                        </div>
                      </div>

                      <div className={streamStyles.timelinePreviewBox}>
                        {preview.map(req => (
                          <button
                            key={req.id}
                            type="button"
                            className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors hover:bg-[var(--surface-row-hover)]"
                            onClick={() => (onRequirement ? onRequirement(req) : onVersion(version.id))}
                          >
                            <StateGlyph state={req.state} />
                            {req.key && <span className="shrink-0 font-mono text-[11px] text-muted">{req.key}</span>}
                            <span className="min-w-0 flex-1 truncate text-foreground">{req.title}</span>
                            <span className="shrink-0"><Status state={req.state} /></span>
                          </button>
                        ))}
                        {total > preview.length && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 justify-self-start px-2 py-1 text-xs text-muted hover:text-foreground"
                            onClick={() => onVersion(version.id)}
                          >
                            <span>查看全部 {total} 项需求</span>
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </button>
                        )}
                      </div>
                    </Card>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
