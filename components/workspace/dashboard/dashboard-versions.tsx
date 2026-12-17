'use client'

import { Chip } from '@heroui/react/chip'
import { ArrowRight, Check, ChevronDown, FolderGit2, Layers, Plus } from 'lucide-react'
import { useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { directionsByVersion, normalizeDirectionName } from '../../../lib/business-lines'
import { priorityRank, VERSION_HEALTHS } from '../../../lib/constants'
import type { Requirement, Version } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { Progress } from '../../ui/progress'
import { DirectionBadge } from '../shared/direction-badge'
import { StateGlyph, Status, VersionStatus } from '../shared/status'
import type { DashboardHealthFilter } from './dashboard-business-directory'
import streamStyles from './dashboard-stream.module.scss'

interface DashboardVersionsProps {
  versions: Version[]
  allVersionCount: number
  projectCount: number
  healthFilter: DashboardHealthFilter
  activeDirection?: string
  requirements: Requirement[]
  streamTabs?: ReactNode
  onVersion: (id: number) => void
  onDirection?: (direction: string) => void
  onRequirement?: (requirement: Requirement) => void
  onCreate: () => void
  onProjects: () => void
  onPickProject?: () => void
  onResetFilter: () => void
}

function previewRequirements(items: Requirement[]): { visible: Requirement[], hasMore: boolean } {
  const pending = items
    .filter(item => item.state !== 'done' && item.state !== 'canceled')
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.sortOrder - b.sortOrder || a.id - b.id)
  const source = pending.length > 0 ? pending : items
  return { visible: source.slice(0, 4), hasMore: items.length > 4 || source.length > 4 }
}

export function DashboardVersions({
  versions, allVersionCount, projectCount, healthFilter, activeDirection = 'all', requirements, streamTabs,
  onVersion, onDirection, onRequirement, onCreate, onProjects, onPickProject, onResetFilter,
}: DashboardVersionsProps) {
  const byVersion = Map.groupBy(topLevelRequirements(requirements), item => item.versionId)
  const versionDirections = directionsByVersion(requirements)
  const [expandedIds, setExpandedIds] = useState<number[]>(() => {
    const initialLimit = versions.length > 6 ? 1 : 2
    return versions
      .filter(v => v.state === 'open' && (byVersion.get(v.id)?.length ?? 0) > 0)
      .slice(0, initialLimit)
      .map(v => v.id)
  })

  function toggleExpanded(id: number): void {
    setExpandedIds(prev => (prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]))
  }

  if (allVersionCount === 0) {
    return (
      <Card variant="default" className="gap-2.5 border border-border-subtle bg-[var(--surface-lane)] p-2.5 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
          <h2 id="dashboard-versions" className="text-xs font-semibold tracking-tight text-foreground">版本启航时间线</h2>
          <span className="text-[11.5px] text-muted">从首个版本与本地仓库开始</span>
        </div>
        <ol className={streamStyles.timeline} aria-label="版本启航时间线">
          <li>
            <Card variant="default" className="gap-0 border border-border p-3 shadow-[var(--surface-shadow)]">
              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border border-accent bg-accent-soft text-accent-soft-foreground">
                    <Layers aria-hidden="true" className="size-3.5" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">1. 新建迭代版本</span>
                      <Chip size="sm" variant="soft" color="accent"><Chip.Label className="text-[11px]">推荐下一步</Chip.Label></Chip>
                    </div>
                    <p className="text-xs leading-relaxed text-muted">设定目标发布日，集中管理业务需求、子任务与多仓库交付分支。</p>
                  </div>
                </div>
                <Button type="button" size="sm" className="shrink-0" onClick={onCreate}>
                  <Plus aria-hidden="true" />新建版本
                </Button>
              </div>
            </Card>
          </li>
          <li>
            <Card variant="default" className="gap-0 border border-border p-3 shadow-[var(--surface-shadow)]">
              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span className={cn(
                    'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border',
                    projectCount > 0 ? 'border-success bg-success-soft text-success-soft-foreground' : 'border-border bg-default/40 text-muted',
                  )}>
                    {projectCount > 0 ? <Check aria-hidden="true" className="size-3.5" /> : <FolderGit2 aria-hidden="true" className="size-3.5" />}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <span className="text-sm font-semibold text-foreground">
                      {projectCount > 0 ? '2. 本地项目已就绪' : '2. 导入本地项目仓库'}
                    </span>
                    <p className="text-xs leading-relaxed text-muted">
                      {projectCount > 0
                        ? `已关联 ${projectCount} 个本地项目，新建需求时可直接绑定仓库目录。`
                        : '导入 Git 目录后，即可在版本需求中直接关联工作树与分支。'}
                    </p>
                  </div>
                </div>
                {projectCount > 0 ? (
                  <Button type="button" size="xs" variant="ghost" className="shrink-0 text-muted hover:text-foreground" onClick={onProjects}>
                    查看项目库<ArrowRight aria-hidden="true" className="size-3" />
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onPickProject ?? onProjects}>
                    去项目库导入
                  </Button>
                )}
              </div>
            </Card>
          </li>
        </ol>
      </Card>
    )
  }

  return (
    <Card variant="default" className="gap-2.5 border border-border-subtle bg-[var(--surface-lane)] p-2.5 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id="dashboard-versions" className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight text-foreground">
            <span>版本交付流</span>
            <span aria-hidden="true" className="opacity-50">·</span>
            <span className="font-mono tabular-nums text-muted">{versions.length}</span>
          </h2>
          <span className="hidden text-[11.5px] text-muted xl:inline">
            {activeDirection !== 'all' ? '仅展示当前业务关联版本与需求' : '展开版本可快速定位优先级需求'}
          </span>
        </div>
        {streamTabs}
      </div>

      {versions.length === 0 ? (
        <div className={streamStyles.filterEmptyBox}>
          <p className="text-sm font-medium text-foreground">
            {activeDirection !== 'all'
              ? '当前业务线在该筛选下暂无版本'
              : healthFilter === 'attention' ? '当前没有需关注或延期的版本'
              : healthFilter === 'released' ? '当前尚无已归档发布版本' : '当前筛选下暂无版本'}
          </p>
          <p className="mt-1 text-xs text-muted">可重置筛选条件或从左侧切换其它业务线查看迭代。</p>
          <Button type="button" size="xs" variant="outline" className="mt-3" onClick={onResetFilter}>查看全部版本</Button>
        </div>
      ) : (
        <ol className={cn(streamStyles.timeline, 'rm-enter')} aria-label="版本进度时间线">
          {versions.map(version => {
            const items = byVersion.get(version.id) ?? []
            const total = items.length
            const done = items.filter(item => item.state === 'done').length
            const repoNames = [...new Map(items.flatMap(item =>
              item.projects.map(project => [project.projectId, project.projectName] as const),
            )).values()].join('、')
            const lineTags = versionDirections.get(version.id) ?? []
            const healthLabel = version.health && version.health !== 'on_track'
              ? VERSION_HEALTHS.find(item => item.id === version.health)?.label
              : undefined
            const { visible, hasMore } = previewRequirements(items)
            const isOpen = total > 0 && expandedIds.includes(version.id)

            return (
              <li key={version.id}>
                <Card variant="default" className="@container gap-0 border border-border p-3 shadow-[var(--surface-shadow)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 @min-[28rem]:basis-auto @min-[28rem]:flex-1">
                      <button type="button" className={streamStyles.timelineTitleBtn} onClick={() => onVersion(version.id)}>
                        <span className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">{version.name}</span>
                        <ArrowRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted', streamStyles.timelineArrow)} />
                      </button>
                      <VersionStatus state={version.state} />
                      {healthLabel && (
                        <Chip size="sm" variant="soft" color={version.health === 'off_track' ? 'danger' : 'warning'}>
                          <Chip.Label className="text-[11px]">{healthLabel}</Chip.Label>
                        </Chip>
                      )}
                    </div>

                    <div className="flex w-full shrink-0 items-center justify-between gap-2 @min-[28rem]:ms-auto @min-[28rem]:w-auto @min-[28rem]:justify-end">
                      <span className="font-mono text-[11px] tabular-nums text-muted">
                        {version.releaseDate || '未安排日期'}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        {total > 0 ? (
                          <>
                            <span aria-hidden="true" className="font-mono text-[11.5px] tabular-nums text-muted">{done}/{total}</span>
                            <Progress
                              size="sm"
                              className="w-14 shrink-0 gap-0"
                              aria-label={`${version.name} 需求完成进度`}
                              valueLabel={`${done} / ${total} 已完成`}
                              value={done}
                              maxValue={total}
                            />
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              aria-label={isOpen ? `收起 ${version.name} 需求预览` : `展开 ${version.name} 需求预览`}
                              aria-expanded={isOpen}
                              aria-controls={`version-preview-${version.id}`}
                              onClick={() => toggleExpanded(version.id)}
                            >
                              <ChevronDown aria-hidden="true" className={cn('rm-chevron size-3.5 text-muted', isOpen && 'rotate-180')} />
                            </Button>
                          </>
                        ) : (
                          <span className="text-xs text-muted">暂无需求</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {(repoNames || (activeDirection === 'all' && lineTags.length > 0)) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {repoNames && (
                        <span className="inline-flex max-w-[18rem] min-w-0 items-center gap-1 text-[11px] text-muted" title={repoNames}>
                          <FolderGit2 aria-hidden="true" className="size-3 shrink-0" />
                          <span className="truncate">{repoNames}</span>
                        </span>
                      )}
                      {activeDirection === 'all' && lineTags.slice(0, 3).map(tag => (
                        <DirectionBadge
                          key={tag.name}
                          direction={tag.name}
                          count={tag.count}
                          onClick={onDirection ? () => onDirection(tag.name) : undefined}
                        />
                      ))}
                      {activeDirection === 'all' && lineTags.length > 3 && (
                        <span className="font-mono text-[11px] text-muted">+{lineTags.length - 3}</span>
                      )}
                    </div>
                  )}

                  {total > 0 && (
                    <div
                      id={`version-preview-${version.id}`}
                      data-open={isOpen}
                      aria-hidden={!isOpen}
                      inert={!isOpen}
                      className={streamStyles.timelinePreview}
                    >
                      <div className={streamStyles.timelinePreviewInner}>
                        <div className={cn(streamStyles.timelinePreviewBox, '@container')}>
                          {visible.map((req, index) => (
                            <button
                              key={req.id}
                              type="button"
                              style={{ '--rm-stagger': `${index * 24}ms` } as CSSProperties}
                              className={cn(streamStyles.previewRow, '@min-[28rem]:flex-nowrap')}
                              onClick={() => (onRequirement ? onRequirement(req) : onVersion(version.id))}
                            >
                              <StateGlyph state={req.state} />
                              {req.key && <span className="shrink-0 font-mono text-[11px] text-muted">{req.key}</span>}
                              {activeDirection === 'all' && req.direction && (
                                <DirectionBadge direction={normalizeDirectionName(req.direction)} className="max-w-28 shrink-0" />
                              )}
                              <span className="order-last basis-full text-start text-xs leading-snug text-foreground wrap-anywhere @min-[28rem]:order-none @min-[28rem]:basis-auto @min-[28rem]:min-w-0 @min-[28rem]:flex-1 @min-[28rem]:truncate">
                                {req.title}
                              </span>
                              <span className="ms-auto shrink-0 @min-[28rem]:ms-0">
                                <Status state={req.state} />
                              </span>
                            </button>
                          ))}
                          {hasMore && (
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 justify-self-start px-2 py-1 text-xs text-muted transition-colors hover:text-foreground"
                              onClick={() => onVersion(version.id)}
                            >
                              <span>查看全部 {total} 项需求</span>
                              <ArrowRight aria-hidden="true" className="size-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </Card>
              </li>
            )
          })}
        </ol>
      )}
    </Card>
  )
}
