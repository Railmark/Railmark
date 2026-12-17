'use client'

import { CalendarDays, Check, CloudDownload, GitBranch, Kanban, List, RefreshCw, Search, X } from 'lucide-react'
import { useRef } from 'react'
import { UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamSquad } from '../../../lib/cloud/types'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '../../../lib/constants'
import type { Project, Version } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { OptionSelect } from '../../ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { Toggle } from '../../ui/toggle'
import { dateOptions, VersionExtraFilters } from './version-extra-filters'
import type { VersionFilters, VersionViewMode } from './version-list-state'

export interface VersionControlBarProps {
  poolVersions?: Version[]
  filters: VersionFilters
  onFilter: (value: Partial<VersionFilters>) => void
  directions: Array<{ key: string, name: string, count: number }>
  hasUnassignedDirection: boolean
  squads: TeamSquad[]
  projects: Project[]
  hasLocalGit: boolean
  secondaryBoardCount?: number
  attentionCount: number
  hasGitErrors: boolean
  checking: boolean
  fetchingRemote: boolean
  recentlyChecked: boolean
  onRefresh: () => void
  onFetchRemote: () => void
}

export function VersionControlBar(props: VersionControlBarProps) {
  const {
    directions, hasUnassignedDirection, squads, projects, hasLocalGit, secondaryBoardCount = 0,
    attentionCount, hasGitErrors, checking, fetchingRemote, recentlyChecked, onRefresh, onFetchRemote,
    filters, onFilter,
  } = props
  const { query, projectId, direction, squadId, state, priority, category, viewMode, showIssues,
    showAllBoardColumns, waiting, actorId, dateStatus } = filters
  const actors = useTeamStore(state => state.actors)
  const person = actorId === -1 ? '未指派' : actorId === -2 ? '待认领关联'
    : `${actors.find(a => a.id === actorId)?.displayName ?? '待核对'} #${actorId}`
  const planning = viewMode === 'scope' || viewMode === 'staffing'
  const searchRef = useRef<HTMLInputElement>(null)
  const squadName = squadId === -1 ? '未分配小队' : squads.find(s => s.id === squadId)?.name ?? `待核对 #${squadId}`
  const activeExtras = [
    waiting ? { id: 'waiting', label: '待产品确认', clear: () => onFilter({ waiting: false }) } : null,
    actorId ? { id: 'actor', label: person, clear: () => onFilter({ actorId: 0 }) } : null,
    dateStatus !== 'all' ? { id: 'date', label: dateOptions.find(opt => opt.value === dateStatus)?.label, clear: () => onFilter({ dateStatus: 'all' }) } : null,
    state !== 'all' ? { id: 'state', label: requirementStateLabel(state), clear: () => onFilter({ state: 'all' }) } : null,
    priority !== 'all' ? { id: 'priority', label: `优先级·${priorityLabel(priority)}`, clear: () => onFilter({ priority: 'all' }) } : null,
    category !== 'all' ? { id: 'category', label: requirementCategoryLabel(category), clear: () => onFilter({ category: 'all' }) } : null,
    squadId !== 0 && squadName ? { id: 'squad', label: `小队·${squadName}`, clear: () => onFilter({ squadId: 0 }) } : null,
    direction !== 'all' ? { id: 'direction', label: `业务线·${direction === UNASSIGNED_DIRECTION ? '未归属' : directions.find(d => d.key === direction)?.name ?? direction}`, clear: () => onFilter({ direction: 'all' }) } : null,
  ].filter(Boolean) as Array<{ id: string, label: string, clear: () => void }>
  const mobileExtraCount = activeExtras.length + (projectId > 0 ? 1 : 0) + (showIssues ? 1 : 0)

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="flex min-w-0 w-full flex-wrap items-center justify-between gap-1.5 sm:w-auto sm:justify-start">
        <Tabs value={viewMode} onValueChange={v => onFilter({ viewMode: v as VersionViewMode })}>
          <TabsList aria-label="视图切换" className="p-0.5! [&_.tabs__tab]:h-8">
            <TabsTrigger value="list" aria-label="列表视图" className="gap-1">
              <List aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">列表</span>
            </TabsTrigger>
            <TabsTrigger value="board" aria-label="看板视图" className="gap-1">
              <Kanban aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">看板</span>
            </TabsTrigger>
            <TabsTrigger value="calendar" aria-label="日历视图" className="gap-1">
              <CalendarDays aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">日历</span>
            </TabsTrigger>
            {!props.poolVersions && <TabsTrigger value="scope">范围</TabsTrigger>}
            {!props.poolVersions && <TabsTrigger value="staffing">人员</TabsTrigger>}
          </TabsList>
        </Tabs>

        {!planning && <>
          {props.poolVersions && (
            <OptionSelect label="按版本筛选" className="w-auto max-w-44 [&_.select__trigger]:h-9 [&_.select__trigger]:text-xs"
              value={String(filters.targetVersionId)} onChange={value => onFilter({ targetVersionId: Number(value) })}
              options={[{ value: '-1', label: '全部版本' }, { value: '0', label: '待排期' },
                ...props.poolVersions.map(v => ({ value: String(v.id), label: v.name }))]} />
          )}
          {viewMode === 'board' && (
            <Toggle size="sm" pressed={!!showAllBoardColumns} onPressedChange={showAllBoardColumns => onFilter({ showAllBoardColumns })}
              className="h-9 gap-1 rounded-full px-3 text-xs">
              <span>全部状态列</span>
              {secondaryBoardCount > 0 && <span className="font-mono tabular-nums text-muted">({secondaryBoardCount})</span>}
            </Toggle>
          )}

          {(attentionCount > 0 || showIssues) && (
            <Toggle size="sm" pressed={showIssues} onPressedChange={showIssues => onFilter({ showIssues })}
              className={cn('hidden h-9 gap-1 rounded-full px-3 text-xs sm:inline-flex', showIssues && hasGitErrors && 'text-danger')}>
              <GitBranch aria-hidden="true" className="size-3" />
              <span>{hasGitErrors ? '仅看 Git 异常' : '仅看未合入分支'}</span>
              <span className="font-mono tabular-nums text-muted">({attentionCount})</span>
            </Toggle>
          )}

          {projects.length > 0 && (
            <OptionSelect label="按项目筛选" className="hidden w-auto min-w-26 max-w-36 sm:block [&_.select__trigger]:h-9 [&_.select__trigger]:min-h-9 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs" value={String(projectId)}
              onChange={value => onFilter({ projectId: Number(value) })}
              options={[{ value: '0', label: '全部仓库' }, ...projects.map(project => ({
                value: String(project.id), label: project.name,
              }))]} />
          )}

          {(directions.length > 0 || direction !== 'all') && (
            <OptionSelect
              label="按业务线筛选"
              className="hidden w-auto min-w-28 max-w-44 sm:block [&_.select__trigger]:h-9 [&_.select__trigger]:min-h-9 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs"
              value={direction}
              onChange={direction => onFilter({ direction })}
              options={[
                { value: 'all', label: '全部业务线' },
                ...directions.map(item => ({ value: item.key, label: `${item.name} (${item.count})` })),
                ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: '未设业务线' }] : []),
              ]}
            />
          )}

          <VersionExtraFilters {...props} actors={actors}
            activeExtrasCount={activeExtras.length} mobileExtraCount={mobileExtraCount} />

          {activeExtras.map(chip => (
            <Button key={chip.id} type="button" size="xs" variant="secondary" className="h-6 max-w-full gap-1 rounded-full px-2 text-[11px]"
              aria-label={`清除${chip.label}`} onClick={() => { chip.clear(); searchRef.current?.focus({ preventScroll: true }) }}>
              <span className="truncate">{chip.label}</span>
              <X aria-hidden="true" className="size-3" />
            </Button>
          ))}
        </>}
      </div>

      {!planning && <div className="flex min-w-0 basis-full items-center justify-end gap-1.5 sm:basis-auto">
        <InputGroup variant="secondary" className="h-9 min-w-0 flex-1 sm:w-48 sm:flex-initial">
          <InputGroupInput ref={searchRef} aria-label={props.poolVersions ? '搜索需求池' : '搜索当前版本需求'} className="min-w-0 text-xs" placeholder="搜索编号、需求或分支"
            value={query} onChange={event => onFilter({ query: event.target.value })} />
          <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
        </InputGroup>
        {hasLocalGit && (
          <>
            <Button type="button" size="xs" variant="outline" onClick={onRefresh}
              disabled={checking || fetchingRemote} aria-busy={checking}>
              {recentlyChecked ? <Check aria-hidden="true" /> : (
                <RefreshCw aria-hidden="true" className={cn(checking && 'motion-safe:animate-spin')} />
              )}
              核对 Git
            </Button>
            <Button type="button" size="xs" variant="outline"
              aria-label={fetchingRemote ? '正在同步远端' : '同步远端'} title="同步远端"
              onClick={onFetchRemote} disabled={checking || fetchingRemote} aria-busy={fetchingRemote}>
              <CloudDownload aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">同步远端</span>
            </Button>
          </>
        )}
        <span role="status" className="sr-only">
          {fetchingRemote ? '正在同步远端' : checking ? '正在核对 Git' : recentlyChecked ? 'Git 核对完成' : ''}
        </span>
      </div>}
    </div>
  )
}
