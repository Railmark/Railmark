'use client'

import { CalendarDays, Check, CloudDownload, GitBranch, Kanban, List, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react'
import { useRef } from 'react'
import { UNASSIGNED_DIRECTION } from '../../../lib/business-lines'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES, priorityLabel, requirementCategoryLabel, requirementStateLabel } from '../../../lib/constants'
import type { Project } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { isLocalGitAvailable } from '../../../lib/workspace-adapter'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { OptionSelect } from '../../ui/option-select'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import { Toggle } from '../../ui/toggle'
import type { VersionGroupBy, VersionViewMode } from './version-list-state'

interface VersionControlBarProps {
  query: string
  projectId: number
  direction: string
  directions: Array<{ name: string, count: number }>
  hasUnassignedDirection: boolean
  state: string
  priority: string
  category: string
  viewMode: VersionViewMode
  groupBy: VersionGroupBy
  projects: Project[]
  showIssues: boolean
  showAllBoardColumns?: boolean
  secondaryBoardCount?: number
  attentionCount: number
  hasGitErrors: boolean
  checking: boolean
  fetchingRemote: boolean
  recentlyChecked: boolean
  onViewMode: (value: VersionViewMode) => void
  onToggleIssues: (value: boolean) => void
  onToggleAllBoardColumns?: (value: boolean) => void
  onQuery: (value: string) => void
  onProject: (value: number) => void
  onDirection: (value: string) => void
  onState: (value: string) => void
  onPriority: (value: string) => void
  onCategory: (value: string) => void
  onGroupBy: (value: VersionGroupBy) => void
  onRefresh: () => void
  onFetchRemote: () => void
}

export function VersionControlBar(props: VersionControlBarProps) {
  const {
    query, projectId, direction, directions, hasUnassignedDirection,
    state, priority, category, viewMode, groupBy, projects, showIssues,
    showAllBoardColumns, secondaryBoardCount = 0,
    attentionCount, hasGitErrors, checking, fetchingRemote, recentlyChecked,
    onViewMode, onToggleIssues, onToggleAllBoardColumns, onQuery, onProject, onDirection, onState, onPriority, onCategory, onGroupBy, onRefresh, onFetchRemote,
  } = props
  const searchRef = useRef<HTMLInputElement>(null)
  const localGit = isLocalGitAvailable()
  const activeExtras = [
    viewMode === 'list' && state !== 'all' ? { id: 'state', label: requirementStateLabel(state), clear: () => onState('all') } : null,
    priority !== 'all' ? { id: 'priority', label: `优先级·${priorityLabel(priority)}`, clear: () => onPriority('all') } : null,
    category !== 'all' ? { id: 'category', label: requirementCategoryLabel(category), clear: () => onCategory('all') } : null,
    direction !== 'all' ? { id: 'direction', label: `业务线·${direction === UNASSIGNED_DIRECTION ? '未归属' : direction}`, clear: () => onDirection('all') } : null,
  ].filter(Boolean) as Array<{ id: string, label: string, clear: () => void }>
  const mobileExtraCount = activeExtras.length + (projectId > 0 ? 1 : 0) + (showIssues ? 1 : 0)

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="flex min-w-0 w-full flex-wrap items-center justify-between gap-1.5 sm:w-auto sm:justify-start">
        <Tabs value={viewMode} onValueChange={v => onViewMode(v as VersionViewMode)}>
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
          </TabsList>
        </Tabs>

        {viewMode === 'board' && onToggleAllBoardColumns && (
          <Toggle size="sm" pressed={!!showAllBoardColumns} onPressedChange={onToggleAllBoardColumns}
            className="h-9 gap-1 rounded-full px-3 text-xs">
            <span>全部状态列</span>
            {secondaryBoardCount > 0 && <span className="font-mono tabular-nums text-muted">({secondaryBoardCount})</span>}
          </Toggle>
        )}

        {(attentionCount > 0 || showIssues) && (
          <Toggle size="sm" pressed={showIssues} onPressedChange={onToggleIssues}
            className={cn('hidden h-9 gap-1 rounded-full px-3 text-xs sm:inline-flex', showIssues && hasGitErrors && 'text-danger')}>
            <GitBranch aria-hidden="true" className="size-3" />
            <span>{hasGitErrors ? '仅看 Git 异常' : '仅看未合入分支'}</span>
            <span className="font-mono tabular-nums text-muted">({attentionCount})</span>
          </Toggle>
        )}

        {projects.length > 0 && (
          <OptionSelect label="按项目筛选" className="hidden w-auto min-w-26 max-w-36 sm:block [&_.select__trigger]:h-9 [&_.select__trigger]:min-h-9 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs" value={String(projectId)}
            onChange={value => onProject(Number(value))}
            options={[{ value: '0', label: '全部仓库' }, ...projects.map(project => ({
              value: String(project.id), label: project.name,
            }))]} />
        )}

        {(directions.length > 0 || direction !== 'all') && (
          <OptionSelect
            label="按业务线筛选"
            className="hidden w-auto min-w-28 max-w-44 sm:block [&_.select__trigger]:h-9 [&_.select__trigger]:min-h-9 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs"
            value={direction}
            onChange={onDirection}
            options={[
              { value: 'all', label: '全部业务线' },
              ...directions.map(item => ({ value: item.name, label: `${item.name} (${item.count})` })),
              ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: '未设业务线' }] : []),
            ]}
          />
        )}

        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" size="xs" variant={mobileExtraCount ? 'secondary' : 'outline'}
              aria-label="更多筛选与分组" className="h-9 gap-1 rounded-full px-3 text-xs">
              <SlidersHorizontal aria-hidden="true" className="size-3" />
              <span>筛选</span>
              {activeExtras.length > 0 && <span className="hidden font-mono tabular-nums sm:inline">({activeExtras.length})</span>}
              {mobileExtraCount > 0 && <span className="font-mono tabular-nums sm:hidden">({mobileExtraCount})</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 space-y-2.5 rounded-xl p-3 [&_[data-slot=popover-dialog]]:p-0">
            {(directions.length > 0 || direction !== 'all') && (
              <div className="space-y-1 sm:hidden">
                <span className="block px-0.5 text-[11px] font-medium text-muted">业务线</span>
                <OptionSelect label="按业务线筛选" value={direction} onChange={onDirection}
                  options={[
                    { value: 'all', label: '全部业务线' },
                    ...directions.map(item => ({ value: item.name, label: `${item.name} (${item.count})` })),
                    ...(hasUnassignedDirection ? [{ value: UNASSIGNED_DIRECTION, label: '未设业务线' }] : []),
                  ]} />
              </div>
            )}
            {projects.length > 0 && (
              <div className="space-y-1 sm:hidden">
                <span className="block px-0.5 text-[11px] font-medium text-muted">仓库</span>
                <OptionSelect label="按仓库筛选" value={String(projectId)} onChange={value => onProject(Number(value))}
                  options={[{ value: '0', label: '全部仓库' }, ...projects.map(project => ({
                    value: String(project.id), label: project.name,
                  }))]} />
              </div>
            )}
            {(attentionCount > 0 || showIssues) && (
              <div className="sm:hidden">
                <Toggle size="sm" pressed={showIssues} onPressedChange={onToggleIssues}
                  className={cn('h-8 w-full justify-start gap-1.5 rounded-lg px-2.5 text-xs', showIssues && hasGitErrors && 'text-danger')}>
                  <GitBranch aria-hidden="true" className="size-3" />
                  <span>{hasGitErrors ? '仅看 Git 异常' : '仅看未合入分支'}</span>
                  <span className="ms-auto font-mono tabular-nums text-muted">({attentionCount})</span>
                </Toggle>
              </div>
            )}
            {viewMode === 'list' && (
              <div className="space-y-1">
                <span className="block px-0.5 text-[11px] font-medium text-muted">状态</span>
                <OptionSelect label="按状态筛选" value={state} onChange={onState}
                  options={[{ value: 'all', label: '全部状态' }, ...REQUIREMENT_STATES.map(item => ({
                    value: item.id, label: item.label,
                  }))]} />
              </div>
            )}
            <div className="space-y-1">
              <span className="block px-0.5 text-[11px] font-medium text-muted">优先级</span>
              <OptionSelect label="按优先级筛选" value={priority} onChange={onPriority}
                options={[{ value: 'all', label: '全部优先级' }, ...PRIORITIES.map(item => ({
                  value: item.id, label: item.label,
                }))]} />
            </div>
            <div className="space-y-1">
              <span className="block px-0.5 text-[11px] font-medium text-muted">类型</span>
              <OptionSelect label="按类型筛选" value={category} onChange={onCategory}
                options={[{ value: 'all', label: '全部类型' }, ...REQUIREMENT_CATEGORIES]} />
            </div>
            {viewMode === 'list' && (
              <div className="space-y-1">
                <span className="block px-0.5 text-[11px] font-medium text-muted">分组方式</span>
                <OptionSelect label="分组方式" value={groupBy} onChange={value => onGroupBy(value as VersionGroupBy)}
                  options={[
                    { value: 'state', label: '按状态分组' },
                    { value: 'priority', label: '按优先级分组' },
                    { value: 'direction', label: '按业务线分组' },
                  ]} />
              </div>
            )}
            {activeExtras.length > 0 && (
              <Button type="button" size="xs" variant="ghost" className="w-full"
                onClick={() => { onState('all'); onPriority('all'); onCategory('all') }}>
                重置额外筛选
              </Button>
            )}
          </PopoverContent>
        </Popover>

        {activeExtras.map(chip => (
          <Button key={chip.id} type="button" size="xs" variant="secondary" className="h-6 gap-1 rounded-full px-2 text-[11px]"
            aria-label={`清除${chip.label}`} onClick={() => { chip.clear(); searchRef.current?.focus({ preventScroll: true }) }}>
            <span>{chip.label}</span>
            <X aria-hidden="true" className="size-3" />
          </Button>
        ))}
      </div>

      <div className="flex min-w-0 basis-full items-center justify-end gap-1.5 sm:basis-auto">
        <InputGroup variant="secondary" className="h-9 min-w-0 flex-1 sm:w-48 sm:flex-initial">
          <InputGroupInput ref={searchRef} aria-label="搜索当前版本需求" className="min-w-0 text-xs" placeholder="搜索编号、需求或分支"
            value={query} onChange={event => onQuery(event.target.value)} />
          <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
        </InputGroup>
        {localGit && (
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
      </div>
    </div>
  )
}
