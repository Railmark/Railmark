'use client'

import { Plus } from 'lucide-react'
import { useState } from 'react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
} from '../../../lib/business-lines'
import type { Requirement, Workspace } from '../../../lib/mygo'
import type { TeamView } from '../../../lib/types'
import { dashboardVersions, isVersionSortMode } from '../../../lib/version-order'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Separator } from '../../ui/separator'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { DirectionBadge } from '../shared/direction-badge'
import { DashboardContextRail } from './dashboard-context-rail'
import styles from './dashboard.module.scss'
import { DashboardVersions, type DashboardVersionFilter } from './dashboard-versions'

interface DashboardProps {
  data: Workspace
  onCreate: () => void
  onVersion: (id: number) => void
  onDirection?: (direction: string) => void
  onRequirement?: (requirement: Requirement) => void
  onProjects: () => void
  onProject: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export function Dashboard({
  data, onCreate, onVersion, onDirection, onRequirement, onProjects, onProject, onPickProject, onTeamSection,
}: DashboardProps) {
  const { versions, requirements, projects } = data
  const catalog = useBusinessLines(state => state.catalog)
  const [filter, setFilter] = useState<DashboardVersionFilter>('all')
  const [selectedDirection, setSelectedDirection] = useState<string>('all')

  const topReqs = topLevelRequirements(requirements)
  const { lines: businessLines, unassignedCount } = deriveBusinessLines(requirements, catalog)
  const activeDirection =
    selectedDirection === 'all'
    || selectedDirection === UNASSIGNED_DIRECTION
    || businessLines.some(line => line.name === selectedDirection)
      ? selectedDirection
      : 'all'

  const directionMatchesReq = (req: Requirement) => {
    if (activeDirection === 'all') return true
    const clean = normalizeDirectionName(req.direction)
    return activeDirection === UNASSIGNED_DIRECTION ? !clean : clean === activeDirection
  }
  const scopedRequirements = activeDirection === 'all' ? requirements : requirements.filter(directionMatchesReq)
  const scopedVersionIds = new Set(topReqs.filter(directionMatchesReq).map(item => item.versionId))

  const sortedVersions = dashboardVersions(versions, isVersionSortMode(data.versionSortMode) ? data.versionSortMode : 'custom')
  const directionVersions = activeDirection === 'all' ? sortedVersions : sortedVersions.filter(v => scopedVersionIds.has(v.id))
  const openVersions = directionVersions.filter(version => version.state === 'open')
  const openIds = new Set(openVersions.map(version => version.id))
  const attentionVersions = openVersions.filter(version => version.health === 'at_risk' || version.health === 'off_track')
  const pendingCount = topLevelRequirements(scopedRequirements).filter(
    item => openIds.has(item.versionId) && item.state !== 'done' && item.state !== 'canceled',
  ).length

  const filteredVersions = filter === 'open'
    ? openVersions
    : filter === 'attention'
      ? attentionVersions
      : directionVersions

  return (
    <section className="@container rm-enter grid min-w-0 gap-5">
      <h1 tabIndex={-1} className="sr-only">版本工作台</h1>

      <div className={styles.pulseBar}>
        <dl aria-label="工作区概况" className="order-1 flex min-w-0 flex-1 flex-nowrap items-center gap-x-2 @min-[42rem]:flex-initial @min-[42rem]:gap-x-2.5">
          <div className={styles.pulseStat}>
            <dd className="text-base font-semibold tabular-nums text-foreground">{openVersions.length}</dd>
            <dt className="text-xs text-muted whitespace-nowrap">进行中<span className="hidden sm:inline">版本</span></dt>
          </div>
          <Separator orientation="vertical" isDecorative className="h-3.5 shrink-0" />
          <div className={styles.pulseStat}>
            <dd className="text-base font-semibold tabular-nums text-foreground">{pendingCount}</dd>
            <dt className="text-xs text-muted whitespace-nowrap">未完成<span className="hidden sm:inline">需求</span></dt>
          </div>
          <Separator orientation="vertical" isDecorative className="h-3.5 shrink-0" />
          <div className={styles.pulseStat}>
            <dd className="text-base font-semibold tabular-nums text-foreground">{projects.length}</dd>
            <dt className="text-xs text-muted whitespace-nowrap"><span className="hidden sm:inline">本地</span>项目</dt>
          </div>
        </dl>

        {sortedVersions.length > 0 && (
          <div className="order-3 min-w-0 basis-full @min-[42rem]:order-2 @min-[42rem]:me-auto @min-[42rem]:basis-auto">
            <Tabs
              aria-label="版本状态筛选"
              value={filter}
              onValueChange={next => setFilter(next as DashboardVersionFilter)}
            >
              <TabsList>
                <TabsTrigger value="all">全部 ({directionVersions.length})</TabsTrigger>
                <TabsTrigger value="open">进行中 ({openVersions.length})</TabsTrigger>
                <TabsTrigger value="attention">需关注 ({attentionVersions.length})</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        )}

        {sortedVersions.length > 0 && (
          <Button type="button" size="sm" className="order-2 h-7 shrink-0 px-2.5 text-xs @min-[42rem]:order-3 sm:h-8 sm:px-3" onClick={onCreate}>
            <Plus aria-hidden="true" />新建版本
          </Button>
        )}
      </div>

      {businessLines.length > 0 && (
        <div role="group" aria-label="按业务线筛选" className="-mt-2 flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant={activeDirection === 'all' ? 'secondary' : 'outline'}
            aria-pressed={activeDirection === 'all'}
            className="h-6 rounded-full px-2.5 text-[11px]"
            onClick={() => setSelectedDirection('all')}
          >
            全部业务线
          </Button>
          {businessLines.map(line => (
            <DirectionBadge
              key={line.name}
              direction={line.name}
              toneId={line.tone}
              count={line.open > 0 ? line.open : line.total}
              active={activeDirection === line.name}
              className="h-6"
              onClick={() => setSelectedDirection(prev => prev === line.name ? 'all' : line.name)}
            />
          ))}
          {unassignedCount > 0 && (
            <DirectionBadge
              direction={UNASSIGNED_DIRECTION}
              showEmpty
              count={unassignedCount}
              active={activeDirection === UNASSIGNED_DIRECTION}
              className="h-6"
              onClick={() => setSelectedDirection(prev => prev === UNASSIGNED_DIRECTION ? 'all' : UNASSIGNED_DIRECTION)}
            />
          )}
          {activeDirection !== 'all' && onDirection && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="ms-auto h-6 px-2 text-[11px] text-muted hover:text-foreground"
              onClick={() => onDirection(activeDirection)}
            >
              打开业务线工作台 →
            </Button>
          )}
        </div>
      )}

      <div className={styles.splitGrid}>
        <DashboardVersions
          versions={filteredVersions}
          allVersionCount={sortedVersions.length}
          projectCount={projects.length}
          filter={filter}
          activeDirection={activeDirection}
          requirements={scopedRequirements}
          onVersion={onVersion}
          onDirection={onDirection}
          onRequirement={onRequirement}
          onCreate={onCreate}
          onProjects={onProjects}
          onPickProject={onPickProject}
          onResetFilter={() => {
            setFilter('all')
            setSelectedDirection('all')
          }}
        />
        <DashboardContextRail
          projects={projects}
          versions={sortedVersions}
          requirements={requirements}
          onProjects={onProjects}
          onProject={onProject}
          onPickProject={onPickProject}
          onTeamSection={onTeamSection}
        />
      </div>
    </section>
  )
}
