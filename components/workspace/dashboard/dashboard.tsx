'use client'

import { ArrowRight, Plus } from 'lucide-react'
import { useState } from 'react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
} from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Requirement, Workspace } from '../../../lib/mygo'
import type { TeamView } from '../../../lib/types'
import { cn } from '../../../lib/utils'
import { dashboardVersions, isVersionSortMode } from '../../../lib/version-order'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { DirectionDot } from '../shared/direction-badge'
import { DashboardBusinessDirectory, type DashboardHealthFilter } from './dashboard-business-directory'
import { DashboardContextRail } from './dashboard-context-rail'
import { DashboardGroupedStream } from './dashboard-grouped-stream'
import { DashboardVersions } from './dashboard-versions'
import styles from './dashboard.module.scss'

type DashboardStreamMode = 'timeline' | 'grouped'

interface DashboardProps {
  data: Workspace
  onCreate: () => void
  onCreateDirection?: () => void
  onVersion: (id: number) => void
  onDirection?: (direction: string) => void
  onRequirement?: (requirement: Requirement) => void
  onProjects: () => void
  onProject: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export function Dashboard({
  data, onCreate, onCreateDirection, onVersion, onDirection, onRequirement, onProjects, onProject, onPickProject, onTeamSection,
}: DashboardProps) {
  const { versions, requirements, projects } = data
  const catalog = useBusinessLines(state => state.catalog)
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')
  const [healthFilter, setHealthFilter] = useState<DashboardHealthFilter>('all')
  const [selectedDirection, setSelectedDirection] = useState<string>('all')
  const [streamMode, setStreamMode] = useState<DashboardStreamMode>('timeline')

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
  const releasedVersions = directionVersions.filter(version => version.state === 'released')
  const attentionVersions = openVersions.filter(version => version.health === 'at_risk' || version.health === 'off_track')

  const filteredVersions = healthFilter === 'open'
    ? openVersions
    : healthFilter === 'attention'
      ? attentionVersions
      : healthFilter === 'released'
        ? releasedVersions
        : directionVersions

  const activeDirectionLabel = activeDirection === 'all'
    ? '全部业务'
    : activeDirection === UNASSIGNED_DIRECTION ? '未归属业务线' : activeDirection
  const headingTitle = `${activeDirectionLabel} · 关联版本推进`
  const hintText = sortedVersions.length === 0
    ? '先建立业务线或创建首个迭代版本'
    : activeDirection === 'all'
      ? `展示全部 ${businessLines.length} 条业务线的推进版本`
      : `已聚焦「${activeDirectionLabel}」关联版本与本地仓库`

  function resetAllFilters(): void {
    setHealthFilter('all')
    setSelectedDirection('all')
  }

  const streamTabs = sortedVersions.length > 0 ? (
    <Tabs
      aria-label="交付视图切换"
      value={streamMode}
      onValueChange={next => setStreamMode(next as DashboardStreamMode)}
    >
      <TabsList>
        <TabsTrigger value="timeline">按版本时间线</TabsTrigger>
        <TabsTrigger value="grouped">按业务分组</TabsTrigger>
      </TabsList>
    </Tabs>
  ) : undefined

  return (
    <section className={styles.workbenchOuter}>
      <div className={cn('@container rm-enter', styles.workbenchInner)}>
        <header className={styles.topActionBar}>
          <div className={styles.topBarTitleRow}>
            <div className="flex min-w-0 items-center gap-2">
              {activeDirection === 'all' ? (
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />
              ) : (
                <DirectionDot direction={activeDirection} />
              )}
              <h1 tabIndex={-1} className="truncate text-[15.5px] font-semibold tracking-tight text-foreground outline-none">
                {headingTitle}
              </h1>
            </div>

            <span className="hidden text-xs text-muted @min-[52rem]:inline">{hintText}</span>
          </div>

          <div className={styles.topBarActions}>
            {activeDirection !== 'all' && onDirection && (
              <Button type="button" size="sm" variant="outline" onClick={() => onDirection(activeDirection)}>
                <span>进入业务看板</span>
                <ArrowRight aria-hidden="true" className="size-3.5" />
              </Button>
            )}
            {canManage && onCreateDirection && (
              <Button type="button" size="sm" variant="outline" onClick={onCreateDirection}>
                <Plus aria-hidden="true" />新建业务线
              </Button>
            )}
            <Button type="button" size="sm" onClick={onCreate}>
              <Plus aria-hidden="true" />新建版本
            </Button>
          </div>
        </header>

        <div className={styles.mainGrid}>
          <DashboardBusinessDirectory
            lines={businessLines}
            unassignedCount={unassignedCount}
            totalReqCount={topReqs.length}
            openVersionCount={openVersions.length}
            scopedVersionCount={directionVersions.length}
            attentionCount={attentionVersions.length}
            releasedCount={releasedVersions.length}
            activeDirection={activeDirection}
            healthFilter={healthFilter}
            onSelectDirection={setSelectedDirection}
            onSelectHealth={setHealthFilter}
            onCreateDirection={onCreateDirection}
          />

          <div className="min-w-0">
            {streamMode === 'grouped' && sortedVersions.length > 0 ? (
              <DashboardGroupedStream
                versions={filteredVersions}
                requirements={scopedRequirements}
                businessLines={businessLines}
                activeDirection={activeDirection}
                streamTabs={streamTabs}
                onVersion={onVersion}
                onDirection={onDirection}
                onRequirement={onRequirement}
                onSwitchTimeline={() => setStreamMode('timeline')}
                onResetFilter={resetAllFilters}
              />
            ) : (
              <DashboardVersions
                versions={filteredVersions}
                allVersionCount={sortedVersions.length}
                projectCount={projects.length}
                healthFilter={healthFilter}
                activeDirection={activeDirection}
                requirements={scopedRequirements}
                streamTabs={streamTabs}
                onVersion={onVersion}
                onDirection={onDirection}
                onRequirement={onRequirement}
                onCreate={onCreate}
                onProjects={onProjects}
                onPickProject={onPickProject}
                onResetFilter={resetAllFilters}
              />
            )}
          </div>

          <DashboardContextRail
            projects={projects}
            versions={sortedVersions}
            summaryVersions={directionVersions}
            requirements={requirements}
            activeDirection={activeDirection}
            onProjects={onProjects}
            onProject={onProject}
            onVersion={onVersion}
            onPickProject={onPickProject}
            onTeamSection={onTeamSection}
          />
        </div>
      </div>
    </section>
  )
}
