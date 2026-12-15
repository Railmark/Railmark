'use client'

import { CalendarDays, FilePlus2, Pencil, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { countUnmergedProjects, useDeliveryGit } from '../../../lib/delivery-git'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { buildSubIssueMap, deliveryIssues, requirementMatches, topLevelRequirements, versionDates } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Separator } from '../../ui/separator'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementList } from '../requirement/requirement-list'
import { EmptyPanel } from '../shared/empty-panel'
import { SectionHeader } from '../shared/section-header'
import { VersionStatus } from '../shared/status'
import { useVersionGitOverview } from './use-version-git-overview'
import { VersionFilters, VersionViewActions } from './version-filters'
import { VersionHealthPicker } from './version-health-picker'
import { emptyVersionFilters, useVersionLists } from './version-list-state'
import { VersionSummary } from './version-summary'
import styles from './version.module.scss'

interface VersionProps {
  version: Version
  requirements: Requirement[]
  projects: Project[]
  newRequirementId: number
  onEdit: () => void
  onCreate: () => void
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}

export function VersionView(props: VersionProps) {
  const { version, requirements, projects, newRequirementId, onEdit, onCreate, onOpen, onProject, onGit } = props
  const filters = useVersionLists(state => state.filters[version.id] ?? emptyVersionFilters)
  const setFilters = useVersionLists(state => state.setFilters)
  const { query, projectId, state, priority, category, showIssues, viewMode, groupBy } = filters
  const topRequirements = useMemo(() => topLevelRequirements(requirements), [requirements])
  const subIssuesByParent = useMemo(() => buildSubIssueMap(requirements), [requirements])
  const subIssues = useMemo(() => requirements.filter(item => item.parentId > 0), [requirements])
  const { checks, checking, fetchingRemote, recentlyChecked, error, refresh, fetchRemote } = useVersionGitOverview(version.id, requirements)
  const dates = versionDates(version)
  const deliveries = useDeliveryGit(state => state.versions[version.id])
  const unmerged = useMemo(() => countUnmergedProjects(requirements, deliveries), [requirements, deliveries])
  const reloadError = useDeliveryGit(state => state.reloadErrors[version.id])

  const problemProjects = new Set<number>()
  const versionProjects = new Set<number>()
  const issueRequirements = new Set<number>()
  for (const item of requirements) {
    for (const delivery of item.projects) {
      versionProjects.add(delivery.projectId)
      if (deliveryIssues(delivery, checks[delivery.directoryId]?.status).length) {
        problemProjects.add(delivery.projectId)
        issueRequirements.add(item.parentId || item.id)
      }
    }
  }

  const filtered = topRequirements.filter(item => {
    const children = subIssuesByParent.get(item.id) ?? []
    const matchesText = requirementMatches(item, query) || children.some(child => requirementMatches(child, query))
    return matchesText
      && (viewMode === 'board' || state === 'all' || state === item.state)
      && (priority === 'all' || priority === (item.priority || 'none'))
      && (category === 'all' || category === (item.category || 'uncategorized'))
      && (!projectId || item.projects.some(project => project.projectId === projectId))
      && (!showIssues || issueRequirements.has(item.id))
  })

  return (
    <section className="rm-enter min-w-0">
      <header className="space-y-2 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 tabIndex={-1} className="min-w-0 text-[length:var(--text-heading-page)] font-semibold break-words tracking-tight outline-none">
              {version.name}
            </h1>
            <VersionStatus state={version.state} />
            <VersionHealthPicker version={version} />
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="icon-sm" aria-label="编辑版本" title="编辑版本" onClick={onEdit}>
              <Pencil />
            </Button>
            <Button type="button" size="sm" variant={topRequirements.length === 0 ? 'outline' : 'default'} onClick={onCreate} title="新建需求 (C)">
              <Plus />新建需求
            </Button>
          </div>
        </div>
        {version.description && (
          <p className={`${styles.description} text-sm leading-relaxed whitespace-pre-wrap text-muted`}>{version.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <VersionSummary total={topRequirements.length} done={topRequirements.filter(item => item.state === 'done').length}
            subTotal={subIssues.length} subDone={subIssues.filter(item => item.state === 'done').length}
            issues={problemProjects.size} affectedRequirements={issueRequirements.size} unmerged={unmerged}
            showIssues={showIssues} onIssues={showIssues => setFilters(version.id, { ...filters, showIssues })} />
          {dates && (
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <CalendarDays aria-hidden="true" className="size-3" />{dates}
            </span>
          )}
        </div>
      </header>
      <Separator />
      <SectionHeader
        title="需求"
        className="py-2.5"
        meta={showIssues ? (
          <span className="text-xs font-normal tabular-nums text-muted">{filtered.length} / {topRequirements.length} 条</span>
        ) : undefined}
        actions={topRequirements.length > 0 ? (
          <VersionViewActions
            viewMode={viewMode}
            checking={checking}
            fetchingRemote={fetchingRemote}
            recentlyChecked={recentlyChecked}
            onViewMode={viewMode => setFilters(version.id, { ...filters, viewMode })}
            onRefresh={refresh}
            onFetchRemote={() => void fetchRemote()}
          />
        ) : undefined}
      />
      {topRequirements.length > 0 && (
        <VersionFilters query={query} projectId={projectId} state={state} priority={priority} category={category}
          viewMode={viewMode} groupBy={groupBy} showIssues={showIssues}
          projects={projects.filter(project => versionProjects.has(project.id))}
          onClearIssues={() => setFilters(version.id, { ...filters, showIssues: false })}
          onQuery={query => setFilters(version.id, { ...filters, query })}
          onProject={projectId => setFilters(version.id, { ...filters, projectId })}
          onState={state => setFilters(version.id, { ...filters, state })}
          onPriority={priority => setFilters(version.id, { ...filters, priority })}
          onCategory={category => setFilters(version.id, { ...filters, category })}
          onGroupBy={groupBy => setFilters(version.id, { ...filters, groupBy })} />
      )}
      <ErrorLine message={error || (reloadError ? `未合并统计刷新失败：${reloadError}` : '')} />
      {filtered.length > 0 ? (
        viewMode === 'board' ? (
          <RequirementBoard requirements={filtered} subIssuesByParent={subIssuesByParent} checks={checks} onOpen={onOpen} />
        ) : (
          <RequirementList versionId={version.id} requirements={filtered} subIssuesByParent={subIssuesByParent}
            groupBy={groupBy} checks={checks} selectedId={newRequirementId}
            onOpen={onOpen} onProject={onProject} onGit={onGit} />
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
            <Button type="button" size="sm" onClick={onCreate}>
              <Plus aria-hidden="true" />新建需求
            </Button>
          )} />
      )}
    </section>
  )
}
