'use client'

import { Chip } from '@heroui/react/chip'
import { Compass, Layers, Pencil, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  UNASSIGNED_DIRECTION,
  useBusinessLines,
} from '../../../lib/business-lines'
import { useGitChecks } from '../../../lib/git-checks'
import type { Project, Requirement, Version } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { dashboardVersions, isVersionSortMode } from '../../../lib/version-order'
import { buildSubIssueMap, requirementMatches, topLevelRequirements } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { RequirementBoard } from '../requirement/requirement-board'
import { RequirementCalendar } from '../requirement/requirement-calendar'
import { DirectionDot } from '../shared/direction-badge'
import { EmptyPanel } from '../shared/empty-panel'
import type { VersionViewMode } from '../version/version-list-state'
import { DirectionControls, type DirectionGroupBy } from './direction-controls'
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
  onCreateRequirement: (direction: string) => void
  onEditDirection: (name: string) => void
  onOpenRequirement: (requirement: Requirement) => void
  onOpenVersion: (id: number) => void
  onSelectDirection: (name: string) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}) {
  const isUnassigned = direction === UNASSIGNED_DIRECTION
  const cleanDirection = isUnassigned ? '' : normalizeDirectionName(direction)
  const displayName = isUnassigned ? '未归属业务线' : cleanDirection

  const catalog = useBusinessLines(state => state.catalog)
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

  const summary = useMemo(
    () => deriveBusinessLines(requirements, catalog).lines.find(line => line.name === cleanDirection),
    [requirements, catalog, cleanDirection],
  )
  const orderedVersions = useMemo(
    () => dashboardVersions(versions, isVersionSortMode(versionSortMode) ? versionSortMode : 'custom'),
    [versions, versionSortMode],
  )
  const versionById = useMemo(() => new Map(orderedVersions.map(v => [v.id, v])), [orderedVersions])
  const versionNamesById = useMemo(() => new Map(orderedVersions.map(v => [v.id, v.name])), [orderedVersions])

  const subIssuesByParent = useMemo(() => buildSubIssueMap(requirements), [requirements])
  const lineRequirements = useMemo(
    () => topLevelRequirements(requirements).filter(item =>
      isUnassigned ? !normalizeDirectionName(item.direction) : normalizeDirectionName(item.direction) === cleanDirection),
    [requirements, isUnassigned, cleanDirection],
  )

  const coveredVersions = useMemo(
    () => orderedVersions.filter(v => lineRequirements.some(req => req.versionId === v.id)),
    [orderedVersions, lineRequirements],
  )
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
      && (viewMode !== 'list' || stateFilter === 'all' || stateFilter === item.state)
      && (priority === 'all' || priority === (item.priority || 'none'))
      && (category === 'all' || category === (item.category || 'uncategorized'))
      && (!projectId || item.projects.some(p => p.projectId === projectId))
  })

  const doneCount = lineRequirements.filter(item => item.state === 'done').length
  const primaryVersionId = coveredVersions.find(v => v.state === 'open')?.id
    ?? orderedVersions.find(v => v.state === 'open')?.id
    ?? orderedVersions[0]?.id

  return (
    <section className="rm-enter min-w-0">
      <header className="space-y-1 border-b border-separator pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {isUnassigned ? (
              <Compass aria-hidden="true" className="size-4.5 shrink-0 text-muted" />
            ) : (
              <DirectionDot direction={cleanDirection} toneId={summary?.tone} className="size-2.5" />
            )}
            <h1 tabIndex={-1} className="min-w-0 text-[length:var(--text-heading-page)] font-semibold break-words tracking-tight outline-none">
              {displayName}
            </h1>
            {lineRequirements.length > 0 && (
              <Chip size="sm" variant="soft" color={doneCount === lineRequirements.length ? 'success' : 'default'}>
                <Chip.Label className="font-mono text-[11px] tabular-nums">{doneCount} / {lineRequirements.length} 已完成</Chip.Label>
              </Chip>
            )}
            {coveredVersions.length > 0 && (
              <Chip size="sm" variant="secondary" className="gap-1">
                <Layers aria-hidden="true" className="size-3 text-muted" />
                <Chip.Label className="font-mono text-[11px] tabular-nums">跨 {coveredVersions.length} 个版本</Chip.Label>
              </Chip>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {!isUnassigned && (
              <Button type="button" variant="outline" size="xs" aria-label="编辑业务线" onClick={() => onEditDirection(cleanDirection)}>
                <Pencil aria-hidden="true" className="size-3.5" />编辑业务线
              </Button>
            )}
            {orderedVersions.length > 0 && (
              <Button type="button" size="xs" variant="default" onClick={() => onCreateRequirement(cleanDirection)}>
                <Plus aria-hidden="true" className="size-3.5" />新建需求
              </Button>
            )}
          </div>
        </div>
        {summary?.description && (
          <p className="line-clamp-1 text-xs text-muted" title={summary.description}>{summary.description}</p>
        )}
      </header>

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
            versionId={primaryVersionId}
            requirements={filtered}
            subIssuesByParent={subIssuesByParent}
            checks={checks}
            showAllColumns={showAllBoardColumns}
            defaultDirection={cleanDirection}
            versionNamesById={versionNamesById}
            onOpen={onOpenRequirement}
          />
        ) : viewMode === 'calendar' ? (
          <RequirementCalendar
            versions={coveredVersions.length > 0 ? coveredVersions : orderedVersions}
            requirements={filtered}
            checks={checks}
            onCreate={orderedVersions.length > 0 ? () => onCreateRequirement(cleanDirection) : undefined}
            onOpen={onOpenRequirement}
          />
        ) : (
          <DirectionVersionList
            requirements={filtered}
            versions={orderedVersions}
            subIssuesByParent={subIssuesByParent}
            groupBy={groupBy}
            checks={checks}
            onCreate={orderedVersions.length > 0 ? () => onCreateRequirement(cleanDirection) : undefined}
            onOpen={onOpenRequirement}
            onVersion={onOpenVersion}
            onProject={onProject}
            onGit={onGit}
            onDirection={onSelectDirection}
          />
        )
      ) : (
        <EmptyPanel
          variant="page"
          icon={<Compass aria-hidden="true" className="size-4.5" />}
          title={lineRequirements.length ? '没有符合筛选条件的需求' : `「${displayName}」下还没有需求`}
          body={lineRequirements.length
            ? '尝试放宽版本、状态或关键词筛选。'
            : orderedVersions.length > 0
              ? '可直接在此新建归属该业务线的需求，或把已有需求改配到此业务线。'
              : '请先在左侧新建一个迭代版本，即可为该业务线登记与排期需求。'}
          action={lineRequirements.length ? (
            <Button type="button" size="sm" variant="outline" onClick={() => {
              setVersionFilter('all'); setProjectId(0); setStateFilter('all'); setPriority('all'); setCategory('all'); setQuery('')
            }}>清除筛选</Button>
          ) : orderedVersions.length > 0 ? (
            <Button type="button" size="sm" onClick={() => onCreateRequirement(cleanDirection)}>
              <Plus aria-hidden="true" />新建需求
            </Button>
          ) : undefined}
        />
      )}
    </section>
  )
}
