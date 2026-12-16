'use client'

import { Chip } from '@heroui/react/chip'
import { ArrowRight, CalendarDays, FilePlus2, Pencil, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { normalizeDirectionName, UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import { useDeliveryGit } from '../../../lib/delivery-git'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { buildSubIssueMap, deliveryIssues, requirementMatches, topLevelRequirements, versionDates } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementCalendar } from '../requirement/requirement-calendar'
import { RequirementList } from '../requirement/requirement-list'
import { EmptyPanel } from '../shared/empty-panel'
import { VersionStatus } from '../shared/status'
import { useVersionGitOverview } from './use-version-git-overview'
import { VersionControlBar } from './version-filters'
import { VersionHealthPicker } from './version-health-picker'
import { emptyVersionFilters, useVersionLists } from './version-list-state'
import styles from './version.module.scss'

interface VersionProps {
  version: Version
  requirements: Requirement[]
  projects: Project[]
  newRequirementId: number
  onEdit: () => void
  onCreate: (direction?: string) => void
  onOpen: (requirement: Requirement) => void
  onDirection?: (direction: string) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}

export function VersionView(props: VersionProps) {
  const { version, requirements, projects, newRequirementId, onEdit, onCreate, onOpen, onDirection, onProject, onGit } = props
  const filters = useVersionLists(state => state.filters[version.id] ?? emptyVersionFilters)
  const setFilters = useVersionLists(state => state.setFilters)
  const { query, projectId, direction, state, priority, category, showIssues, viewMode, groupBy } = filters
  const topRequirements = useMemo(() => topLevelRequirements(requirements), [requirements])
  const subIssuesByParent = useMemo(() => buildSubIssueMap(requirements), [requirements])
  const subIssues = useMemo(() => requirements.filter(item => item.parentId > 0), [requirements])
  const openProjects = useWorkspace(state => state.openProjects)
  const { checks, checking, fetchingRemote, recentlyChecked, error, refresh, fetchRemote } = useVersionGitOverview(version.id, requirements)
  const dates = versionDates(version)
  const reloadError = useDeliveryGit(state => state.reloadErrors[version.id])

  const problemProjects = new Set<number>()
  const versionProjects = new Set<number>()
  const issueRequirements = new Set<number>()
  const unmergedRequirements = new Set<number>()
  for (const item of requirements) {
    const topId = item.parentId || item.id
    for (const delivery of item.projects) {
      versionProjects.add(delivery.projectId)
      if (!delivery.branch || (delivery.state !== 'done' && delivery.state !== 'merged')) {
        unmergedRequirements.add(topId)
      }
      if (deliveryIssues(delivery, checks[delivery.directoryId]?.status).length) {
        problemProjects.add(delivery.projectId)
        issueRequirements.add(topId)
      }
    }
  }
  const hasGitErrors = issueRequirements.size > 0
  const attentionIds = hasGitErrors ? issueRequirements : unmergedRequirements
  const doneCount = topRequirements.filter(item => item.state === 'done').length
  const subDoneCount = subIssues.filter(item => item.state === 'done').length

  const directionSummary = useMemo(() => {
    const counts = new Map<string, number>()
    let hasUnassigned = false
    for (const item of topRequirements) {
      const clean = normalizeDirectionName(item.direction)
      if (!clean) {
        hasUnassigned = true
        continue
      }
      counts.set(clean, (counts.get(clean) ?? 0) + 1)
    }
    const list = [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    return { list, hasUnassigned }
  }, [topRequirements])

  const activeDirectionFilter = direction && direction !== 'all' ? direction : 'all'
  const createWithDirection = () =>
    onCreate(activeDirectionFilter !== 'all' && activeDirectionFilter !== UNASSIGNED_DIRECTION ? activeDirectionFilter : undefined)

  const filtered = topRequirements.filter(item => {
    const children = subIssuesByParent.get(item.id) ?? []
    const matchesText = requirementMatches(item, query) || children.some(child => requirementMatches(child, query))
    const cleanDir = normalizeDirectionName(item.direction)
    const matchesDir = activeDirectionFilter === 'all'
      || (activeDirectionFilter === UNASSIGNED_DIRECTION ? !cleanDir : cleanDir === activeDirectionFilter)
    return matchesText
      && matchesDir
      && (viewMode !== 'list' || state === 'all' || state === item.state)
      && (priority === 'all' || priority === (item.priority || 'none'))
      && (category === 'all' || category === (item.category || 'uncategorized'))
      && (!projectId || item.projects.some(project => project.projectId === projectId))
      && (!showIssues || attentionIds.has(item.id))
  })

  return (
    <section className="rm-enter min-w-0">
      <header className="space-y-1 border-b border-separator pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h1 tabIndex={-1} className="min-w-0 text-[length:var(--text-heading-page)] font-semibold break-words tracking-tight outline-none">
              {version.name}
            </h1>
            <VersionStatus state={version.state} />
            <VersionHealthPicker version={version} />
            {problemProjects.size > 0 && (
              <Chip size="sm" variant="soft" color="danger">
                <Chip.Label className="text-[11px] tabular-nums">{problemProjects.size} 仓 Git 异常</Chip.Label>
              </Chip>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {versionProjects.size > 0 && (
              <Button type="button" variant="outline" size="xs" onClick={openProjects}>
                查看关联 {versionProjects.size} 项目
                <ArrowRight aria-hidden="true" className="size-3" />
              </Button>
            )}
            <Button type="button" variant="outline" size="icon-xs" aria-label="编辑版本" title="编辑版本" onClick={onEdit}>
              <Pencil className="size-3.5" />
            </Button>
            {topRequirements.length > 0 && (
              <Button type="button" size="xs" variant="default" onClick={createWithDirection} title="新建需求 (C)">
                <Plus className="size-3.5" />新建需求
              </Button>
            )}
          </div>
        </div>
        {(topRequirements.length > 0 || subIssues.length > 0 || dates || version.description) && (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted">
            {topRequirements.length > 0 && (
              <span className="font-mono tabular-nums">{doneCount} / {topRequirements.length} 已完成</span>
            )}
            {subIssues.length > 0 && (
              <span className="font-mono tabular-nums">· 子任务 {subDoneCount} / {subIssues.length}</span>
            )}
            {dates && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <CalendarDays aria-hidden="true" className="size-3 shrink-0 opacity-80" />
                {dates}
              </span>
            )}
            {version.description && (
              <p className={`${styles.description} min-w-0 flex-1 basis-full truncate sm:basis-auto`} title={version.description}>{version.description}</p>
            )}
          </div>
        )}
      </header>

      {topRequirements.length > 0 && (
        <VersionControlBar
          query={query}
          projectId={projectId}
          direction={activeDirectionFilter}
          directions={directionSummary.list}
          hasUnassignedDirection={directionSummary.hasUnassigned}
          state={state}
          priority={priority}
          category={category}
          viewMode={viewMode}
          groupBy={groupBy}
          projects={projects.filter(project => versionProjects.has(project.id))}
          showIssues={showIssues}
          showAllBoardColumns={filters.showAllBoardColumns}
          secondaryBoardCount={filtered.filter(item => !['todo', 'in_progress', 'in_review', 'done'].includes(item.state)).length}
          attentionCount={attentionIds.size}
          hasGitErrors={hasGitErrors}
          checking={checking}
          fetchingRemote={fetchingRemote}
          recentlyChecked={recentlyChecked}
          onViewMode={viewMode => setFilters(version.id, { ...filters, viewMode })}
          onToggleIssues={showIssues => setFilters(version.id, { ...filters, showIssues })}
          onToggleAllBoardColumns={showAllBoardColumns => setFilters(version.id, { ...filters, showAllBoardColumns })}
          onQuery={query => setFilters(version.id, { ...filters, query })}
          onProject={projectId => setFilters(version.id, { ...filters, projectId })}
          onDirection={direction => setFilters(version.id, { ...filters, direction })}
          onState={state => setFilters(version.id, { ...filters, state })}
          onPriority={priority => setFilters(version.id, { ...filters, priority })}
          onCategory={category => setFilters(version.id, { ...filters, category })}
          onGroupBy={groupBy => setFilters(version.id, { ...filters, groupBy })}
          onRefresh={refresh}
          onFetchRemote={() => void fetchRemote()}
        />
      )}
      <ErrorLine message={error || (reloadError ? `未合并统计刷新失败：${reloadError}` : '')} />
      {filtered.length > 0 ? (
        viewMode === 'board' ? (
          <RequirementBoard
            versionId={version.id}
            requirements={filtered}
            subIssuesByParent={subIssuesByParent}
            checks={checks}
            showAllColumns={filters.showAllBoardColumns}
            defaultDirection={activeDirectionFilter !== 'all' && activeDirectionFilter !== UNASSIGNED_DIRECTION ? activeDirectionFilter : ''}
            onOpen={onOpen}
          />
        ) : viewMode === 'calendar' ? (
          <RequirementCalendar version={version} requirements={filtered} checks={checks} onCreate={createWithDirection} onOpen={onOpen} />
        ) : (
          <RequirementList versionId={version.id} requirements={filtered} subIssuesByParent={subIssuesByParent}
            groupBy={groupBy} checks={checks} selectedId={newRequirementId}
            onCreate={createWithDirection} onOpen={onOpen} onProject={onProject} onGit={onGit} onDirection={onDirection} />
        )
      ) : (
        <EmptyPanel variant="page" icon={<FilePlus2 aria-hidden="true" className="size-4.5" />}
          title={topRequirements.length ? showIssues && error ? '当前筛选下暂无可显示的异常结果' : '没有符合条件的需求' : '当前版本还没有需求'}
          body={topRequirements.length ? '尝试放宽筛选条件或清空搜索关键词。' : '新建需求后，可在这里跟进进度、拆分子任务与核对各仓库 Git 状态。'}
          action={topRequirements.length ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setFilters(version.id, { ...emptyVersionFilters, viewMode, groupBy })}>
              清除筛选
            </Button>
          ) : (
            <Button type="button" size="sm" onClick={createWithDirection}>
              <Plus aria-hidden="true" />新建需求
            </Button>
          )} />
      )}
    </section>
  )
}
