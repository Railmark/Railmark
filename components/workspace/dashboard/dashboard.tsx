'use client'

import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { Requirement, Workspace } from '../../../lib/mygo'
import type { TeamView } from '../../../lib/types'
import { dashboardVersions } from '../../../lib/version-order'
import { topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { Separator } from '../../ui/separator'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { DashboardContextRail } from './dashboard-context-rail'
import styles from './dashboard.module.scss'
import { DashboardVersions, type DashboardVersionFilter } from './dashboard-versions'

interface DashboardProps {
  data: Workspace
  onCreate: () => void
  onVersion: (id: number) => void
  onRequirement?: (requirement: Requirement) => void
  onProjects: () => void
  onProject: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export function Dashboard({
  data, onCreate, onVersion, onRequirement, onProjects, onProject, onPickProject, onTeamSection,
}: DashboardProps) {
  const { versions, requirements, projects } = data
  const [filter, setFilter] = useState<DashboardVersionFilter>('all')

  const sortedVersions = dashboardVersions(versions)
  const openVersions = sortedVersions.filter(version => version.state === 'open')
  const openIds = new Set(openVersions.map(version => version.id))
  const attentionVersions = openVersions.filter(version => version.health === 'at_risk' || version.health === 'off_track')
  const pendingCount = topLevelRequirements(requirements).filter(
    item => openIds.has(item.versionId) && item.state !== 'done' && item.state !== 'canceled',
  ).length

  const filteredVersions = filter === 'open'
    ? openVersions
    : filter === 'attention'
      ? attentionVersions
      : sortedVersions

  return (
    <section className="@container rm-enter grid min-w-0 gap-5">
      <h1 tabIndex={-1} className="sr-only">版本工作台</h1>

      <div className={styles.pulseBar}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <dl aria-label="工作区概况" className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <div className={styles.pulseStat}>
              <dd className="text-base font-semibold tabular-nums text-foreground">{openVersions.length}</dd>
              <dt className="text-xs text-muted">进行中版本</dt>
            </div>
            <Separator orientation="vertical" isDecorative className="h-3.5" />
            <div className={styles.pulseStat}>
              <dd className="text-base font-semibold tabular-nums text-foreground">{pendingCount}</dd>
              <dt className="text-xs text-muted">未完成需求</dt>
            </div>
            <Separator orientation="vertical" isDecorative className="h-3.5" />
            <div className={styles.pulseStat}>
              <dd className="text-base font-semibold tabular-nums text-foreground">{projects.length}</dd>
              <dt className="text-xs text-muted">本地项目</dt>
            </div>
          </dl>

          {sortedVersions.length > 0 && (
            <Tabs
              aria-label="版本状态筛选"
              value={filter}
              onValueChange={next => setFilter(next as DashboardVersionFilter)}
            >
              <TabsList>
                <TabsTrigger value="all">全部 ({sortedVersions.length})</TabsTrigger>
                <TabsTrigger value="open">进行中 ({openVersions.length})</TabsTrigger>
                <TabsTrigger value="attention">需关注 ({attentionVersions.length})</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
        </div>

        <Button type="button" size="sm" onClick={onCreate}>
          <Plus aria-hidden="true" />新建版本
        </Button>
      </div>

      <div className={styles.splitGrid}>
        <DashboardVersions
          versions={filteredVersions}
          allVersionCount={sortedVersions.length}
          projectCount={projects.length}
          filter={filter}
          requirements={requirements}
          onVersion={onVersion}
          onRequirement={onRequirement}
          onCreate={onCreate}
          onProjects={onProjects}
          onPickProject={onPickProject}
          onResetFilter={() => setFilter('all')}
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
