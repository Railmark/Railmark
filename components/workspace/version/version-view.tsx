'use client'

import { appLocale, t } from '@/lib/i18n'
import { ArrowLeft, ArrowRight, FilePlus2, Pencil, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BatchPlanning } from './batch-planning'
import { directions, filterRequirements } from './requirement-filters'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useDeliveryGit } from '@/lib/delivery-git'
import type { OpenSource } from '@/lib/requirement-source'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { hasBoundLocalGit } from '@/lib/workspace-adapter'
import { buildSubIssueMap, deliveryIssues, topLevelRequirements, versionDates } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { TabStage } from '@/components/ui/view-transition'
import { ScopePanel } from '../direction/scope-panel'
import { StaffingPanel } from '../team/staffing-panel'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementCalendar } from '../requirement/requirement-calendar'
import { groupRequirements, RequirementList } from '../requirement/requirement-list'
import { EmptyPanel } from '../shared/empty-panel'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { useVersionGitOverview } from './use-version-git-overview'
import { VersionControlBar } from './version-filters'
import { emptyCollapsedGroups, emptyVersionFilters, useVersionLists } from './version-list-state'
import { VersionHeaderFallback, VersionSummaryStrip, VersionViewTabs } from './version-summary'

interface VersionProps {
  active?: boolean
  version?: Version
  requirements: Requirement[]
  projects: Project[]
  newRequirementId: number
  onEdit?: () => void
  onBackToMatrix?: () => void
  onCreate: (direction?: string, versionId?: number, squadId?: number) => void
  onOpenSource?: OpenSource
  onOpen: (requirement: Requirement) => void
  onDirection?: (direction: string) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}

export function VersionView(props: VersionProps) {
  const { active = true, version, requirements, projects, newRequirementId, onEdit, onCreate, onOpen, onDirection, onProject, onGit } = props
  const viewId = version?.id ?? 0
  const hasHeader = useHasWorkspaceHeader()
  const data = useWorkspace(s => s.data)
  const versions = version ? [version] : []
  const [gapVersionId, setGapVersionId] = useState<number>()
  const [selected, setSelected] = useState<Set<number>>()
  const filters = useVersionLists(state => state.filters[viewId] ?? emptyVersionFilters)
  const setFilters = useVersionLists(state => state.setFilters)
  const collapsedGroups = useVersionLists(state => state.collapsedGroups[viewId] ?? emptyCollapsedGroups)
  const setAllGroupsCollapsed = useVersionLists(state => state.setAllGroupsCollapsed)
  const { query, direction, squadId, showIssues, viewMode, groupBy } = filters
  const actors = useTeamStore(state => state.actors)
  const squads = useTeamStore(state => state.squads)
  const canManage = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId)?.role !== 'member')
  const hasLocalGit = !!version && hasBoundLocalGit(requirements.flatMap(item => item.projects))
  const topRequirements = useMemo(() => topLevelRequirements(requirements), [requirements])
  const subIssuesByParent = useMemo(() => buildSubIssueMap(requirements), [requirements])
  const subIssues = useMemo(() => requirements.filter(item => item.parentId > 0), [requirements])
  const openProjects = useWorkspace(state => state.openProjects)
  const { facts,checks, checking, fetchingRemote, recentlyChecked, error, refresh, fetchRemote } = useVersionGitOverview(viewId, version ? requirements : [],true)
  const dates = version && versionDates(version)
  const reloadError = useDeliveryGit(state => state.reloadErrors[viewId])

  const problemProjects = new Set<number>()
  const versionProjects = new Set<number>()
  const issueRequirements = new Set<number>(facts?.issueRequirements)
  const unmergedRequirements = new Set<number>(facts?.unmergedRequirements)
  for (const item of requirements) {
    if(item.state==="canceled")continue
    const topId = item.parentId || item.id
    for (const delivery of item.projects) {
      versionProjects.add(delivery.projectId)
      if (!facts && (!delivery.branch || (delivery.state !== 'done' && delivery.state !== 'merged'))) {
        unmergedRequirements.add(topId)
      }
      if (!facts && deliveryIssues(delivery, checks[delivery.directoryId]?.status).length) {
        problemProjects.add(delivery.projectId)
        issueRequirements.add(topId)
      }
    }
  }
  const hasGitErrors = issueRequirements.size > 0
  const attentionIds = hasGitErrors ? issueRequirements : unmergedRequirements
  const doneCount = topRequirements.filter(item => item.state === 'done').length
  const subDoneCount = subIssues.filter(item => item.state === 'done').length

  const validCount = topRequirements.filter(item => item.state !== 'canceled').length
  const directionSummary = useMemo(() => directions(topRequirements), [topRequirements, appLocale])
  const line = directionSummary.list.find(row => row.key === direction || row.name === direction)
  const defaultDirection = data?.planning?.lines.some(l => l.name === line?.name && l.archivedAt) ? undefined : line?.name
  const targetId = version?.id ?? Math.max(filters.targetVersionId, 0)
  const readOnly = versions.some(v => v.id === targetId && v.state === 'released')
  const create = (name?: string, squad?: number) => onCreate(name ?? defaultDirection, targetId, squad ?? (squadId > 0 ? squadId : undefined))
  const { filtered, calendar } = filterRequirements(topRequirements, subIssuesByParent, filters, attentionIds, versions, data, actors)

  const planning = viewMode === 'staffing' || viewMode === 'scope'
  const gap = data?.versions.find(v => v.id === gapVersionId && v.state === 'open')
  const batching = data && viewMode === 'list' && !readOnly
  const gitIssueCount = facts?.gitIssues ?? problemProjects.size
  const listGroupKeys = useMemo(
    () => (viewMode === 'list' ? groupRequirements(filtered, groupBy, squads).map(g => g.key) : []),
    [viewMode, filtered, groupBy, squads],
  )
  const allGroupsCollapsed = listGroupKeys.length > 0 && listGroupKeys.every(key => !!collapsedGroups[key])
  const handleFilter = (patch: Partial<typeof filters>) => {
    if (patch.targetVersionId !== undefined || patch.viewMode !== undefined) setSelected(undefined)
    setFilters(viewId, { ...filters, ...patch })
  }

  const tabsNode = <VersionViewTabs value={viewMode} hasHeader={hasHeader} onChange={next => handleFilter({ viewMode: next })} />

  const secondaryVariant = hasHeader ? 'ghost' : 'outline'
  const actionsNode = (
    <>
      {props.onBackToMatrix ? (
        <Button type="button" variant={secondaryVariant} size="xs" onClick={props.onBackToMatrix}>
          <ArrowLeft aria-hidden />{t('返回本地项目')}
        </Button>
      ) : versionProjects.size > 0 && (
        <Button type="button" variant={secondaryVariant} size="xs" onClick={openProjects}>
          {t('查看关联')} {versionProjects.size} {t('项目')}
          <ArrowRight aria-hidden="true" className="size-3" />
        </Button>
      )}
      {batching && !selected && filtered.length > 0 && (
        <Button type="button" variant={secondaryVariant} size="xs" onClick={() => setSelected(new Set())}>{t('批量调整')}</Button>
      )}
      {onEdit && canManage && (
        <Button type="button" variant={secondaryVariant} size="xs" className="rounded-full"
          aria-label={t('编辑版本')} title={t('编辑版本')} onClick={onEdit}>
          <Pencil className="size-3.5" aria-hidden="true" />{t('编辑')}
        </Button>
      )}
      {!readOnly && !planning && !selected && topRequirements.length > 0 && (
        <Button type="button" size="xs" variant="default" onClick={() => create()} title={t('新建需求 (C)')}>
          <Plus className="size-3.5" />{t('新建需求')}
        </Button>
      )}
    </>
  )

  return (
    <section className="rm-enter min-w-0">
      {hasHeader && (
        <>
          <WorkspaceHeaderSlot active={active} tabs={(topRequirements.length > 0 || version) ? tabsNode : undefined} actions={actionsNode} />
          <h1 tabIndex={-1} className="sr-only">{version?.name ?? t('需求池')}</h1>
        </>
      )}
      {hasHeader && version ? (
        <VersionSummaryStrip
          version={version}
          canManage={canManage}
          readOnly={readOnly}
          doneCount={doneCount}
          validCount={validCount}
          subDoneCount={subDoneCount}
          subTotal={subIssues.length}
          dates={dates}
          dirtyProjects={facts?.dirtyProjects}
          unmerged={facts?.unmerged}
          failuresCount={facts?.failures.length}
          gitIssueCount={gitIssueCount}
          attentionCount={attentionIds.size}
          hasGitErrors={hasGitErrors}
          showIssues={showIssues}
          onToggleIssues={next => handleFilter({ showIssues: next })}
        />
      ) : !hasHeader && (
        <VersionHeaderFallback
          version={version}
          canManage={canManage}
          readOnly={readOnly}
          topCount={topRequirements.length}
          doneCount={doneCount}
          validCount={validCount}
          subDoneCount={subDoneCount}
          subTotal={subIssues.length}
          dates={dates}
          actions={actionsNode}
        />
      )}

      {(topRequirements.length > 0 || version) && (
        <VersionControlBar
          tabsNode={hasHeader ? undefined : tabsNode}
          hideInlineGitToggle={hasHeader && !!version}
          allGroupsCollapsed={listGroupKeys.length > 1 ? allGroupsCollapsed : undefined}
          onToggleAllGroups={listGroupKeys.length > 1 ? () => setAllGroupsCollapsed(viewId, listGroupKeys, !allGroupsCollapsed) : undefined}
          filters={{ ...filters, direction: line?.key ?? direction }}
          onFilter={handleFilter}
          directions={directionSummary.list}
          hasUnassignedDirection={directionSummary.hasUnassigned}
          squads={squads}
          projects={projects.filter(project => versionProjects.has(project.id))}
          hasLocalGit={hasLocalGit}
          secondaryBoardCount={filtered.filter(item => !['todo', 'in_progress', 'in_review', 'done'].includes(item.state)).length}
          attentionCount={attentionIds.size}
          hasGitErrors={hasGitErrors}
          checking={checking}
          fetchingRemote={fetchingRemote}
          recentlyChecked={recentlyChecked}
          onRefresh={refresh}
          onFetchRemote={() => void fetchRemote()}
        />
      )}
      {gap && !selected && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl bg-default/50 px-3 py-2 text-xs" role="status">
          <span className="min-w-0 wrap-anywhere">{t('已调整范围。')}{gap.name} {t('有负责人缺少对应时段的安排。')}</span>
          <Button type="button" size="xs" variant="outline" className="rounded-full" onClick={() => {
            setFilters(gap.id, { ...emptyVersionFilters, viewMode: 'staffing' })
            useWorkspace.getState().openVersion(gap.id)
            setGapVersionId(undefined)
          }}>{t('补充排期')}</Button>
          <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => setGapVersionId(undefined)}>{t('关闭')}</Button>
        </div>
      )}
      {batching && selected && (
        <div className="mb-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {t('已选择')} {selected.size} {t('条')}
            <Button type="button" variant="outline" size="xs" onClick={() => setSelected(new Set(filtered.map(item => item.id)))}>
              {t('选择筛选结果中的主需求')}
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => setSelected(undefined)}>{t('退出批量调整')}</Button>
          </div>
          {selected.size > 0 && (
            <BatchPlanning data={data} ids={[...selected]} onClose={id => {
              setSelected(undefined)
              setGapVersionId(id)
            }} />
          )}
        </div>
      )}
      <ErrorLine message={error || (reloadError ? t('未合并统计刷新失败：{0}', reloadError) : '')} />
      <TabStage tabKey={`${viewId}:${viewMode}`}>
        {version && viewMode === 'scope' ? (
          <ScopePanel versionId={version.id} onCreate={onCreate} onOpen={onOpen} />
        ) : version && viewMode === 'staffing' ? (
          <StaffingPanel versionId={version.id} />
        ) : filtered.length > 0 ? (
          viewMode === 'board' ? (
            <RequirementBoard
              versionId={targetId}
              defaultCategory={filters.category}
              defaultSquadId={Math.max(squadId, 0)}
              readOnly={readOnly}
              requirements={filtered}
              subIssuesByParent={subIssuesByParent}
              checks={checks}
              showAllColumns={filters.showAllBoardColumns}
              defaultDirection={defaultDirection}
              onOpen={onOpen} onOpenSource={props.onOpenSource}
            />
          ) : viewMode === 'calendar' ? (
            <RequirementCalendar version={version}
              requirements={calendar} checks={checks}
              onCreate={readOnly ? undefined : () => create()} readOnly={readOnly} onOpen={onOpen} onOpenSource={props.onOpenSource} />
          ) : (
            <RequirementList versionId={viewId} requirements={filtered} subIssuesByParent={subIssuesByParent}
              selection={batching && selected ? { ids: selected, toggle: (id, checked) => {
                const next = new Set(selected)
                if (checked) next.add(id)
                else next.delete(id)
                setSelected(next)
              } } : undefined}
              groupBy={groupBy} checks={checks} selectedId={newRequirementId}
              expandMatches={!!query || !!filters.actorId || filters.waiting || filters.dateStatus !== 'all'}
              onCreate={readOnly ? undefined : create} onOpen={onOpen} onOpenSource={props.onOpenSource} onProject={onProject} onGit={onGit} onDirection={onDirection} />
          )
        ) : (
          <EmptyPanel variant="page" icon={<FilePlus2 aria-hidden="true" className="size-4.5" />}
            title={topRequirements.length ? showIssues && error ? t('当前筛选下暂无可显示的异常结果') : t('没有符合条件的需求') : t('当前版本还没有需求')}
            body={topRequirements.length ? t('尝试放宽筛选条件或清空搜索关键词。') : readOnly ? t('重新打开版本后可以调整范围。') : t('只需标题就能记录需求，版本和负责人可以稍后安排。')}
            action={topRequirements.length ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setFilters(viewId, { ...emptyVersionFilters, viewMode, groupBy })}>
                {t('清除筛选')}
              </Button>
            ) : !readOnly && (
              <Button type="button" size="sm" onClick={() => create()}>
                <Plus aria-hidden="true" />{t('新建需求')}
              </Button>
            )} />
        )}
      </TabStage>
    </section>
  )
}
