'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Compass, Layers, Pencil, Pin, PinOff, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
} from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useGitChecks } from '@/lib/git-checks'
import type { OpenSource } from '@/lib/requirement-source'
import type { Project, Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { dashboardVersions, isVersionSortMode } from '@/lib/version-order'
import { buildSubIssueMap, requirementMatches, topLevelRequirements } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementCalendar } from '../requirement/requirement-calendar'
import { DirectionDot } from '../shared/direction-badge'
import { EmptyPanel } from '../shared/empty-panel'
import type { VersionViewMode } from '../version/version-list-state'
import { DirectionControls, type DirectionGroupBy } from './direction-controls'
import { ScopePanel } from './scope-panel'
import { DirectionVersionList } from './direction-version-list'

export function DirectionView({
  direction,
  versions,
  versionSortMode,
  requirements,
  projects,
  onCreateRequirement,
  onEditDirection,
  onOpenRequirement,
  onOpenSource,
  onOpenVersion,
  onSelectDirection,
  onProject,
  onGit,
}: {
  direction: string
  versions: Version[]
  versionSortMode: string
  requirements: Requirement[]
  projects: Project[]
  onCreateRequirement: (direction: string, versionId?: number, squadId?: number, plannedDate?: string) => void
  onEditDirection: (name: string) => void
  onOpenSource?: OpenSource
  onOpenRequirement: (requirement: Requirement) => void
  onOpenVersion: (id: number) => void
  onSelectDirection: (name: string) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}) {
  const isUnassigned = direction === UNASSIGNED_DIRECTION
  const cleanDirection = isUnassigned ? '' : normalizeDirectionName(direction)
  const displayName = isUnassigned ? t('未归属业务线') : cleanDirection

  const catalog = useBusinessLines(state => state.catalog)
  const upsertLine = useBusinessLines(state => state.upsertLine)
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')
  const line = catalog.find(item => item.name === cleanDirection)
  const owner = useTeamStore(state => state.actors.find(actor => actor.id === line?.ownerId))
  const archived = Boolean(line?.archivedAt)
  const checks = useGitChecks(state => state.checks)
  const [viewMode, setViewMode] = useState<VersionViewMode>('list')
  const [groupBy, setGroupBy] = useState<DirectionGroupBy>('version')
  const [versionFilter, setVersionFilter] = useState('all')
  const [projectId, setProjectId] = useState(0)
  const [stateFilter, setStateFilter] = useState('all')
  const [priority, setPriority] = useState('all')
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const [showAllBoardColumns, setShowAllBoardColumns] = useState(false)

  const orderedVersions = useMemo(
    () => dashboardVersions(versions, isVersionSortMode(versionSortMode) ? versionSortMode : 'custom'),
    [versions, versionSortMode],
  )
  const versionById = useMemo(() => new Map(orderedVersions.map(v => [v.id, v])), [orderedVersions])
  const versionNamesById = useMemo(() => new Map(orderedVersions.map(v => [v.id, v.name])), [orderedVersions])

  const subIssuesByParent = useMemo(() => buildSubIssueMap(requirements), [requirements])
  const lineRequirements = useMemo(
    () => topLevelRequirements(requirements).filter(item =>
      item.businessLineId ? item.businessLineId === line?.id : normalizeDirectionName(item.direction) === cleanDirection),
    [requirements, cleanDirection, line?.id],
  )

  const coveredVersions = useMemo(() => {
    const ids = new Set(lineRequirements.map(req => req.versionId))
    return orderedVersions.filter(v => ids.has(v.id))
  }, [orderedVersions, lineRequirements])
  const coveredProjects = useMemo(() => {
    const ids = new Set(lineRequirements.flatMap(req => req.projects.map(p => p.projectId)))
    return projects.filter(p => ids.has(p.id))
  }, [projects, lineRequirements])

  const filtered = lineRequirements.filter(item => {
    const children = subIssuesByParent.get(item.id) ?? []
    const matchesText = requirementMatches(item, query) || children.some(child => requirementMatches(child, query))
    const vState = versionById.get(item.versionId)?.state
    const matchesVersion = versionFilter === 'all'
      || (versionFilter === 'open' ? vState === 'open' : String(item.versionId) === versionFilter)
    return matchesText
      && matchesVersion
      && (stateFilter === 'all' || stateFilter === item.state)
      && (priority === 'all' || priority === (item.priority || 'none'))
      && (category === 'all' || category === (item.category || 'uncategorized'))
      && (!projectId || item.projects.some(p => p.projectId === projectId))
  })

  const doneCount = lineRequirements.filter(item => item.state === 'done').length
  const validCount = lineRequirements.filter(item => item.state !== 'canceled').length
  const selectedVersion = versionById.get(Number(versionFilter))
  const create = archived ? undefined : (versionId?: number, plannedDate?: string) => {
    const target = versionId !== undefined ? versionId
      : selectedVersion?.state === 'open' ? selectedVersion.id : undefined
    if (plannedDate) onCreateRequirement(cleanDirection, target, undefined, plannedDate)
    else if (target !== undefined) onCreateRequirement(cleanDirection, target)
    else onCreateRequirement(cleanDirection)
  }

  return (
    <section className="rm-enter min-w-0">
      <header className="space-y-1 border-b border-separator pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {isUnassigned ? (
              <Compass aria-hidden="true" className="size-4.5 shrink-0 text-muted" />
            ) : (
              <DirectionDot direction={cleanDirection} toneId={line?.tone} className="size-2.5" />
            )}
            <h1 tabIndex={-1} className="min-w-0 text-[length:var(--text-heading-page)] font-semibold break-words tracking-tight outline-none">
              {displayName}
            </h1>
            {archived && <span className="text-xs text-muted">{t('已归档')}</span>}
            {line?.ownerId ? <span className="min-w-0 truncate text-xs text-muted">{t('负责人')} {owner?.displayName ?? t('待核对')} · #{line.ownerId}</span> : null}
            {lineRequirements.length > 0 && (
              <Chip size="sm" variant="soft" color={validCount && doneCount === validCount ? 'success' : 'default'}>
                <Chip.Label className="font-mono text-[11px] tabular-nums">{validCount ? t('{0} / {1} 已完成', doneCount, validCount) : t('暂无有效需求')}</Chip.Label>
              </Chip>
            )}
            {coveredVersions.length > 1 && (
              <Chip size="sm" variant="secondary" className="gap-1">
                <Layers aria-hidden="true" className="size-3 text-muted" />
                <Chip.Label className="font-mono text-[11px] tabular-nums">{t('跨')} {coveredVersions.length} {t('个版本')}</Chip.Label>
              </Chip>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {line?.id && (
              <Button type="button" variant="ghost" size="icon-sm" aria-label={line.pinned ? t('取消置顶') : t('置顶业务线')}
                aria-pressed={Boolean(line.pinned)} onClick={() => upsertLine({ name: line.name, pinned: !line.pinned })}>
                {line.pinned ? <PinOff /> : <Pin />}
              </Button>
            )}
            {!isUnassigned && canManage && (
              <Button type="button" variant="outline" size="sm" aria-label={t('编辑业务线')} onClick={() => onEditDirection(cleanDirection)}>
                <Pencil aria-hidden="true" className="size-3.5" />{t('编辑业务线')}
              </Button>
            )}
            {create && (
              <Button type="button" size="sm" variant="default" onClick={() => create()}>
                <Plus aria-hidden="true" className="size-3.5" />{t('新建需求')}
              </Button>
            )}
          </div>
        </div>
        {line?.description && (
          <OverflowTip as="p" className="line-clamp-1 text-xs text-muted" text={line.description} />
        )}
      </header>

      {line?.id && versions.length > 0 && (
        <ScopePanel lineId={line.id} onCreate={onCreateRequirement} onOpen={onOpenRequirement} />
      )}

      {lineRequirements.length > 0 && (
        <DirectionControls
          viewMode={viewMode}
          groupBy={groupBy}
          versionFilter={versionFilter}
          projectId={projectId}
          state={stateFilter}
          priority={priority}
          category={category}
          query={query}
          showAllBoardColumns={showAllBoardColumns}
          secondaryBoardCount={filtered.filter(item => !['todo', 'in_progress', 'in_review', 'done'].includes(item.state)).length}
          versions={coveredVersions}
          projects={coveredProjects}
          onViewMode={setViewMode}
          onGroupBy={setGroupBy}
          onVersionFilter={setVersionFilter}
          onProject={setProjectId}
          onState={setStateFilter}
          onPriority={setPriority}
          onCategory={setCategory}
          onQuery={setQuery}
          onToggleAllBoardColumns={setShowAllBoardColumns}
        />
      )}

      {filtered.length > 0 ? (
        viewMode === 'board' ? (
          <RequirementBoard
            versionId={selectedVersion?.id ?? 0}
            readOnly={archived || selectedVersion?.state === 'released'}
            requirements={filtered}
            subIssuesByParent={subIssuesByParent}
            checks={checks}
            showAllColumns={showAllBoardColumns || (stateFilter !== 'all' && !['todo', 'in_progress', 'in_review', 'done'].includes(stateFilter))}
            defaultCategory={category}
            defaultDirection={cleanDirection}
            versionNamesById={versionNamesById}
            onOpen={onOpenRequirement} onOpenSource={onOpenSource}
          />
        ) : viewMode === 'calendar' ? (
          <RequirementCalendar
            readOnly={archived || selectedVersion?.state === 'released'}
            versions={coveredVersions.length > 0 ? coveredVersions : orderedVersions}
            requirements={filtered}
            checks={checks}
            onCreate={create ? plannedDate => create(undefined, plannedDate) : undefined}
            onOpen={onOpenRequirement} onOpenSource={onOpenSource}
          />
        ) : (
          <DirectionVersionList
            requirements={filtered}
            versions={orderedVersions}
            subIssuesByParent={subIssuesByParent}
            groupBy={groupBy}
            checks={checks}
            onCreate={create}
            onOpen={onOpenRequirement} onOpenSource={onOpenSource}
            onVersion={onOpenVersion}
            onProject={onProject}
            onGit={onGit}
            onDirection={onSelectDirection}
          />
        )
      ) : (
        <EmptyPanel
          className="mt-3"
          variant="page"
          icon={<Compass aria-hidden="true" className="size-4.5" />}
          title={lineRequirements.length ? t('没有符合筛选条件的需求') : t('「{0}」下还没有需求', displayName)}
          body={lineRequirements.length
            ? t('尝试放宽版本、状态或关键词筛选。')
            : archived ? t('恢复业务线后可以继续登记需求。') : t('先记下需求，有了版本再排期。')}
          action={lineRequirements.length ? (
            <Button type="button" size="sm" variant="outline" onClick={() => {
              setVersionFilter('all'); setProjectId(0); setStateFilter('all'); setPriority('all'); setCategory('all'); setQuery('')
            }}>{t('清除筛选')}</Button>
          ) : undefined}
        />
      )}
    </section>
  )
}
