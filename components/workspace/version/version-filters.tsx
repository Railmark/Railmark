import { Check, CloudDownload, Kanban, List, RefreshCw, Search, X } from 'lucide-react'
import { useRef } from 'react'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES } from '../../../lib/constants'
import type { Project } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { OptionSelect } from '../../ui/option-select'
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs'
import type { VersionGroupBy, VersionViewMode } from './version-list-state'

export function VersionViewActions({
  viewMode,
  checking,
  fetchingRemote,
  recentlyChecked,
  onViewMode,
  onRefresh,
  onFetchRemote,
}: {
  viewMode: VersionViewMode
  checking: boolean
  fetchingRemote: boolean
  recentlyChecked: boolean
  onViewMode: (value: VersionViewMode) => void
  onRefresh: () => void
  onFetchRemote: () => void
}) {
  return (
    <div className="flex items-center gap-2">
      <Tabs value={viewMode} onValueChange={v => onViewMode(v as VersionViewMode)}>
        <TabsList aria-label="视图切换">
          <TabsTrigger value="list" aria-label="列表视图">
            <List aria-hidden="true" className="size-3.5" />
          </TabsTrigger>
          <TabsTrigger value="board" aria-label="看板视图">
            <Kanban aria-hidden="true" className="size-3.5" />
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Button type="button" size="sm" variant="outline" onClick={onFetchRemote}
        disabled={checking || fetchingRemote} aria-busy={fetchingRemote}>
        <CloudDownload aria-hidden="true" />
        {fetchingRemote ? '同步远端…' : '同步远端'}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={onRefresh}
        disabled={checking || fetchingRemote} aria-busy={checking}>
        {recentlyChecked ? <Check aria-hidden="true" /> : (
          <RefreshCw aria-hidden="true" className={cn(checking && 'motion-safe:animate-spin')} />
        )}
        核对 Git
      </Button>
      <span role="status" className="sr-only">
        {fetchingRemote ? '正在同步远端' : checking ? '正在核对 Git' : recentlyChecked ? 'Git 核对完成' : ''}
      </span>
    </div>
  )
}

interface VersionFiltersProps {
  query: string
  projectId: number
  state: string
  priority: string
  category: string
  viewMode: VersionViewMode
  groupBy: VersionGroupBy
  projects: Project[]
  showIssues: boolean
  onClearIssues: () => void
  onQuery: (value: string) => void
  onProject: (value: number) => void
  onState: (value: string) => void
  onPriority: (value: string) => void
  onCategory: (value: string) => void
  onGroupBy: (value: VersionGroupBy) => void
}

export function VersionFilters({
  query, projectId, state, priority, category, viewMode, groupBy, projects, showIssues,
  onClearIssues, onQuery, onProject, onState, onPriority, onCategory, onGroupBy,
}: VersionFiltersProps) {
  const search = useRef<HTMLInputElement>(null)

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 pb-3">
      <InputGroup variant="secondary" className="min-w-44 flex-1 sm:max-w-64">
        <InputGroupInput ref={search} aria-label="搜索当前版本需求" className="min-w-0" placeholder="搜索 RM-编号、需求或分支"
          value={query} onChange={event => onQuery(event.target.value)} />
        <InputGroupAddon><Search aria-hidden="true" className="size-4" /></InputGroupAddon>
      </InputGroup>
      <OptionSelect label="按项目筛选" className="max-w-36" value={String(projectId)}
        onChange={value => onProject(Number(value))}
        options={[{ value: '0', label: '全部项目' }, ...projects.map(project => ({
          value: String(project.id), label: project.name,
        }))]} />
      {viewMode === 'list' && (
        <OptionSelect label="按状态筛选" value={state} onChange={onState}
          options={[{ value: 'all', label: '全部状态' }, ...REQUIREMENT_STATES.map(item => ({
            value: item.id, label: item.label,
          }))]} />
      )}
      <OptionSelect label="按优先级筛选" value={priority} onChange={onPriority}
        options={[{ value: 'all', label: '全部优先级' }, ...PRIORITIES.map(item => ({
          value: item.id, label: item.label,
        }))]} />
      <OptionSelect label="按类型筛选" value={category} onChange={onCategory}
        options={[{ value: 'all', label: '全部类型' }, ...REQUIREMENT_CATEGORIES]} />
      {viewMode === 'list' && (
        <OptionSelect label="分组方式" value={groupBy} onChange={value => onGroupBy(value as VersionGroupBy)}
          options={[
            { value: 'state', label: '按状态分组' },
            { value: 'priority', label: '按优先级分组' },
            { value: 'direction', label: '按方向分组' },
          ]} />
      )}
      {showIssues && (
        <Button type="button" size="sm" variant="secondary" aria-label="清除 Git 异常筛选" onClick={() => {
          onClearIssues()
          search.current?.focus({ preventScroll: true })
        }}>
          仅看 Git 异常<X />
        </Button>
      )}
    </div>
  )
}
