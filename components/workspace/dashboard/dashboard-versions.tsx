'use client'

import { Chip } from '@heroui/react/chip'
import { AlertTriangle, ArrowRight, Check, ChevronDown, FolderGit2, Layers, Plus } from 'lucide-react'
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { directionsByVersion, normalizeDirectionName } from '../../../lib/business-lines'
import { priorityRank, VERSION_HEALTHS } from '../../../lib/constants'
import type { Requirement, Version } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Progress } from '../../ui/progress'
import { DirectionBadge } from '../shared/direction-badge'
import { StateGlyph, Status, VersionStatus } from '../shared/status'
import styles from './dashboard.module.scss'

export type DashboardVersionFilter = 'all' | 'open' | 'attention'

interface DashboardVersionsProps {
  versions: Version[]
  allVersionCount: number
  projectCount: number
  filter: DashboardVersionFilter
  activeDirection?: string
  requirements: Requirement[]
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
  return { visible: source.slice(0, 3), hasMore: items.length > 3 || source.length > 3 }
}

function nodeTone(version: Version): { tone: 'danger' | 'warning' | 'active' | 'done', icon: 'alert' | 'layers' | 'check' } {
  if (version.health === 'off_track') return { tone: 'danger', icon: 'alert' }
  if (version.health === 'at_risk') return { tone: 'warning', icon: 'alert' }
  if (version.state === 'open') return { tone: 'active', icon: 'layers' }
  return { tone: 'done', icon: 'check' }
}

export function DashboardVersions({
  versions, allVersionCount, projectCount, filter, activeDirection = 'all', requirements,
  onVersion, onDirection, onRequirement, onCreate, onProjects, onPickProject, onResetFilter,
}: DashboardVersionsProps) {
  const byVersion = Map.groupBy(topLevelRequirements(requirements), item => item.versionId)
  const versionDirections = directionsByVersion(requirements)
  const [expandedId, setExpandedId] = useState<number | null>(() => (
    versions.find(v => v.state === 'open' && (byVersion.get(v.id)?.length ?? 0) > 0)?.id ?? null
  ))

  if (allVersionCount === 0) {
    return (
      <section aria-labelledby="dashboard-versions" className="min-w-0">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="dashboard-versions" className="text-xs font-semibold tracking-tight text-muted">版本启航时间线</h2>
        </div>
        <ol className={styles.timeline} aria-label="版本启航时间线">
          <li className={styles.timelineItem}>
            <div className={styles.timelineNode} data-tone="active"><Layers aria-hidden="true" className="size-3.5" /></div>
            <div className={styles.timelineCard}>
              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">1. 新建迭代版本</span>
                    <Chip size="sm" variant="soft" color="accent"><Chip.Label className="text-[11px]">推荐下一步</Chip.Label></Chip>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">设定目标发布日，集中管理需求、子任务与多仓库交付分支。</p>
                </div>
                <Button type="button" size="sm" className="shrink-0" onClick={onCreate}><Plus aria-hidden="true" />新建版本</Button>
              </div>
            </div>
          </li>
          <li className={styles.timelineItem}>
            <div className={styles.timelineNode} data-tone={projectCount > 0 ? 'done' : 'idle'}>
              {projectCount > 0 ? <Check aria-hidden="true" className="size-3.5" /> : <FolderGit2 aria-hidden="true" className="size-3.5" />}
            </div>
            <div className={styles.timelineCard}>
              <div className="flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="text-sm font-semibold text-foreground">
                    {projectCount > 0 ? '2. 本地项目已就绪' : '2. 导入本地项目仓库'}
                  </span>
                  <p className="text-xs leading-relaxed text-muted">
                    {projectCount > 0
                      ? `已关联 ${projectCount} 个本地项目，新建需求时可直接绑定仓库目录。`
                      : '导入 Git 目录后，即可在版本需求中直接关联工作树与分支。'}
                  </p>
                </div>
                {projectCount > 0 ? (
                  <Button type="button" size="xs" variant="ghost" className="shrink-0 text-muted hover:text-foreground" onClick={onProjects}>
                    查看项目库<ArrowRight aria-hidden="true" className="size-3" />
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onPickProject ?? onProjects}>去项目库导入</Button>
                )}
              </div>
            </div>
          </li>
        </ol>
      </section>
    )
  }

  return (
    <section aria-labelledby="dashboard-versions" className="min-w-0">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id="dashboard-versions" className="text-xs font-semibold tracking-tight text-muted">
          版本时间线<span aria-hidden="true" className="mx-1 opacity-60">·</span>{versions.length}
        </h2>
      </div>

      {versions.length === 0 ? (
        <div className={styles.filterEmptyBox}>
          <p className="text-sm font-medium text-foreground">
            {activeDirection !== 'all'
              ? '当前业务线在该筛选下暂无版本'
              : filter === 'attention' ? '当前没有需关注或延期的版本' : '当前筛选下暂无版本'}
          </p>
          <p className="text-xs text-muted">可切换回「全部」或清空业务线筛选查看其它迭代。</p>
          <Button type="button" size="xs" variant="outline" className="mt-1" onClick={onResetFilter}>查看全部版本</Button>
        </div>
      ) : (
        <ol className={styles.timeline} aria-label="版本进度时间线">
          {versions.map(version => {
            const items = byVersion.get(version.id) ?? []
            const total = items.length
            const done = items.filter(item => item.state === 'done').length
            const projects = [...new Map(items.flatMap(item =>
              item.projects.map(project => [project.projectId, project.projectName] as const),
            )).values()].join('、')
            const lineTags = versionDirections.get(version.id) ?? []
            const { tone, icon } = nodeTone(version)
            const healthLabel = version.health && version.health !== 'on_track'
              ? VERSION_HEALTHS.find(item => item.id === version.health)?.label
              : undefined
            const { visible, hasMore } = previewRequirements(items)
            const isOpen = total > 0 && expandedId === version.id

            return (
              <li key={version.id} className={styles.timelineItem}>
                <div className={styles.timelineNode} data-tone={tone} aria-hidden="true">
                  {icon === 'alert' && <AlertTriangle className="size-3.5" />}
                  {icon === 'layers' && <Layers className="size-3.5" />}
                  {icon === 'check' && <Check className="size-3.5" />}
                </div>
                <div className={styles.timelineCard}>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
                    <span className="font-mono text-[11px] tabular-nums text-muted">
                      {version.releaseDate || '未安排日期'}
                    </span>
                    <VersionStatus state={version.state} />
                    {healthLabel && (
                      <Chip size="sm" variant="soft" color={version.health === 'off_track' ? 'danger' : 'warning'}>
                        <Chip.Label className="text-[11px]">{healthLabel}</Chip.Label>
                      </Chip>
                    )}
                    {projects && (
                      <span className="inline-flex min-w-0 items-center gap-1 text-[11.5px] text-muted" title={projects}>
                        <FolderGit2 aria-hidden="true" className="size-3 shrink-0" />
                        <span className="truncate">{projects}</span>
                      </span>
                    )}
                    {lineTags.slice(0, 3).map(tag => (
                      <DirectionBadge
                        key={tag.name}
                        direction={tag.name}
                        count={tag.count}
                        onClick={onDirection ? () => onDirection(tag.name) : undefined}
                      />
                    ))}
                    {lineTags.length > 3 && (
                      <span className="font-mono text-[10.5px] text-muted">+{lineTags.length - 3}</span>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <button type="button" className={styles.timelineTitleBtn} onClick={() => onVersion(version.id)}>
                      <span className="truncate text-sm font-semibold tracking-tight text-foreground">{version.name}</span>
                      <ArrowRight aria-hidden="true" className={cn('size-3.5 shrink-0 text-muted', styles.timelineArrow)} />
                    </button>
                    <div className="ms-auto flex shrink-0 items-center gap-2">
                      {total > 0 ? (
                        <>
                          <span aria-hidden="true" className="text-xs tabular-nums text-muted">{done} / {total}</span>
                          <Progress size="sm" className="w-16 shrink-0 gap-0"
                            aria-label={`${version.name} 需求完成进度`} valueLabel={`${done} / ${total} 已完成`}
                            value={done} maxValue={total} />
                          <Button type="button" size="xs" variant="ghost"
                            aria-label={isOpen ? `收起 ${version.name} 需求预览` : `展开 ${version.name} 需求预览`}
                            aria-expanded={isOpen} aria-controls={`version-preview-${version.id}`}
                            onClick={() => setExpandedId(prev => prev === version.id ? null : version.id)}>
                            <ChevronDown aria-hidden="true" className={cn('rm-chevron size-3.5 text-muted', isOpen && 'rotate-180')} />
                          </Button>
                        </>
                      ) : (
                        <span className="text-xs text-muted">暂无需求</span>
                      )}
                    </div>
                  </div>

                  {total > 0 && (
                    <div id={`version-preview-${version.id}`} data-open={isOpen} aria-hidden={!isOpen} inert={!isOpen}
                      className={styles.timelinePreview}>
                      <div className={styles.timelinePreviewInner}>
                        <div className={cn(styles.timelinePreviewBox, '@container')}>
                          {visible.map((req, index) => (
                            <button key={req.id} type="button" style={{ '--rm-stagger': `${index * 28}ms` } as CSSProperties}
                              className={cn(styles.previewRow, '@min-[28rem]:flex-nowrap')}
                              onClick={() => (onRequirement ? onRequirement(req) : onVersion(version.id))}>
                              <StateGlyph state={req.state} />
                              {req.key && <span className="shrink-0 font-mono text-[11px] text-muted">{req.key}</span>}
                              {req.direction && <DirectionBadge direction={normalizeDirectionName(req.direction)} className="shrink-0 max-w-28" />}
                              <span className="order-last basis-full text-start text-xs leading-snug text-foreground wrap-anywhere @min-[28rem]:order-none @min-[28rem]:basis-auto @min-[28rem]:min-w-0 @min-[28rem]:flex-1 @min-[28rem]:truncate">{req.title}</span>
                              <span className="ms-auto shrink-0 @min-[28rem]:ms-0">
                                <Status state={req.state} />
                              </span>
                            </button>
                          ))}
                          {hasMore && (
                            <button type="button" className={styles.previewMore} onClick={() => onVersion(version.id)}>
                              <span>查看全部 {total} 项需求</span>
                              <ArrowRight aria-hidden="true" className="size-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
