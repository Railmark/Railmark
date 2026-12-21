'use client'

import { t } from '@/lib/i18n'
import { CalendarDays, Kanban, List, Search, SlidersHorizontal, X } from 'lucide-react'
import { useRef } from 'react'
import { PRIORITIES, REQUIREMENT_CATEGORIES, REQUIREMENT_STATES, priorityLabel, requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import type { Project, Version } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { OptionSelect } from '@/components/ui/option-select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Toggle } from '@/components/ui/toggle'
import type { VersionViewMode } from '../version/version-list-state'

export type DirectionGroupBy = 'version' | 'state' | 'priority'

export function DirectionControls({
  viewMode,
  groupBy,
  versionFilter,
  projectId,
  state,
  priority,
  category,
  query,
  showAllBoardColumns,
  secondaryBoardCount,
  versions,
  projects,
  onViewMode,
  onGroupBy,
  onVersionFilter,
  onProject,
  onState,
  onPriority,
  onCategory,
  onQuery,
  onToggleAllBoardColumns,
}: {
  viewMode: VersionViewMode
  groupBy: DirectionGroupBy
  versionFilter: string
  projectId: number
  state: string
  priority: string
  category: string
  query: string
  showAllBoardColumns: boolean
  secondaryBoardCount: number
  versions: Version[]
  projects: Project[]
  onViewMode: (value: VersionViewMode) => void
  onGroupBy: (value: DirectionGroupBy) => void
  onVersionFilter: (value: string) => void
  onProject: (value: number) => void
  onState: (value: string) => void
  onPriority: (value: string) => void
  onCategory: (value: string) => void
  onQuery: (value: string) => void
  onToggleAllBoardColumns: (value: boolean) => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const activeExtras = [
    state !== 'all' ? { id: 'state', label: requirementStateLabel(state), clear: () => onState('all') } : null,
    priority !== 'all' ? { id: 'priority', label: t('优先级·{0}', priorityLabel(priority)), clear: () => onPriority('all') } : null,
    category !== 'all' ? { id: 'category', label: requirementCategoryLabel(category), clear: () => onCategory('all') } : null,
  ].filter(Boolean) as Array<{ id: string, label: string, clear: () => void }>

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Tabs value={viewMode} onValueChange={v => onViewMode(v as VersionViewMode)}>
          <TabsList aria-label={t('业务线视图切换')} className="p-0.5! [&_.tabs__tab]:h-7">
            <TabsTrigger value="list" aria-label={t('列表视图')} className="gap-1">
              <List aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">{t('列表')}</span>
            </TabsTrigger>
            <TabsTrigger value="board" aria-label={t('看板视图')} className="gap-1">
              <Kanban aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">{t('看板')}</span>
            </TabsTrigger>
            <TabsTrigger value="calendar" aria-label={t('日历视图')} className="gap-1">
              <CalendarDays aria-hidden="true" className="size-3.5" />
              <span className="hidden sm:inline">{t('日历')}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {viewMode === 'board' && (
          <Toggle size="sm" pressed={showAllBoardColumns} onPressedChange={onToggleAllBoardColumns}
            className="h-8 gap-1 rounded-full px-3 text-xs">
            <span>{t('全部状态列')}</span>
            {secondaryBoardCount > 0 && <span className="font-mono tabular-nums text-muted">({secondaryBoardCount})</span>}
          </Toggle>
        )}

        {versions.length > 0 && (
          <OptionSelect
            label={t('按版本筛选')}
            className="w-auto min-w-28 max-w-44 [&_.select__trigger]:h-8 [&_.select__trigger]:min-h-8 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs"
            value={versionFilter}
            onChange={onVersionFilter}
            options={[
              { value: 'all', label: t('全部版本') },
              { value: '0', label: t('待排期') },
              { value: 'open', label: t('仅进行中版本') },
              ...versions.map(v => ({ value: String(v.id), label: v.name })),
            ]}
          />
        )}

        {projects.length > 0 && (
          <OptionSelect
            label={t('按项目筛选')}
            className="w-auto min-w-26 max-w-36 [&_.select__trigger]:h-8 [&_.select__trigger]:min-h-8 [&_.select__trigger]:py-0 [&_.select__trigger]:text-xs"
            value={String(projectId)}
            onChange={value => onProject(Number(value))}
            options={[
              { value: '0', label: t('全部仓库') },
              ...projects.map(p => ({ value: String(p.id), label: p.name })),
            ]}
          />
        )}

        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" size="sm" variant={activeExtras.length ? 'secondary' : 'outline'}
              aria-label={t('更多筛选与分组')} className="h-8 gap-1 rounded-full px-3 text-xs">
              <SlidersHorizontal aria-hidden="true" className="size-3" />
              <span>{t('筛选')}</span>
              {activeExtras.length > 0 && <span className="font-mono tabular-nums">({activeExtras.length})</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 space-y-2.5 rounded-xl p-3 [&_[data-slot=popover-dialog]]:p-0">
            <div className="space-y-1">
              <span className="block px-0.5 text-[11px] font-medium text-muted">{t('状态')}</span>
              <OptionSelect label={t('按状态筛选')} value={state} onChange={onState}
                options={[{ value: 'all', label: t('全部状态') }, ...REQUIREMENT_STATES.map(item => ({
                  value: item.id, label: item.label,
                }))]} />
            </div>
            <div className="space-y-1">
              <span className="block px-0.5 text-[11px] font-medium text-muted">{t('优先级')}</span>
              <OptionSelect label={t('按优先级筛选')} value={priority} onChange={onPriority}
                options={[{ value: 'all', label: t('全部优先级') }, ...PRIORITIES.map(item => ({
                  value: item.id, label: item.label,
                }))]} />
            </div>
            <div className="space-y-1">
              <span className="block px-0.5 text-[11px] font-medium text-muted">{t('类型')}</span>
              <OptionSelect label={t('按类型筛选')} value={category} onChange={onCategory}
                options={[{ value: 'all', label: t('全部类型') }, ...REQUIREMENT_CATEGORIES]} />
            </div>
            {viewMode === 'list' && (
              <div className="space-y-1">
                <span className="block px-0.5 text-[11px] font-medium text-muted">{t('分组方式')}</span>
                <OptionSelect label={t('分组方式')} value={groupBy} onChange={value => onGroupBy(value as DirectionGroupBy)}
                  options={[
                    { value: 'version', label: t('按版本分组') },
                    { value: 'state', label: t('按状态分组') },
                    { value: 'priority', label: t('按优先级分组') },
                  ]} />
              </div>
            )}
            {activeExtras.length > 0 && (
              <Button type="button" size="xs" variant="ghost" className="w-full"
                onClick={() => { onState('all'); onPriority('all'); onCategory('all') }}>
                {t('重置额外筛选')}
              </Button>
            )}
          </PopoverContent>
        </Popover>

        {activeExtras.map(chip => (
          <Button key={chip.id} type="button" size="xs" variant="secondary" className="h-6 gap-1 rounded-full px-2 text-[11px]"
            aria-label={t('清除{0}', chip.label)} onClick={() => { chip.clear(); searchRef.current?.focus({ preventScroll: true }) }}>
            <span>{chip.label}</span>
            <X aria-hidden="true" className="size-3" />
          </Button>
        ))}
      </div>

      <div className="flex w-full min-w-0 items-center justify-end gap-1.5 sm:w-auto">
        <InputGroup variant="secondary" className="h-8 min-w-0 flex-1 sm:w-48 sm:flex-initial">
          <InputGroupAddon><Search aria-hidden="true" className="size-3.5 text-muted" /></InputGroupAddon>
          <InputGroupInput ref={searchRef} aria-label={t('搜索业务线需求')} className="min-w-0 text-xs" placeholder={t('搜索编号、需求或分支')}
            value={query} onChange={event => onQuery(event.target.value)} />
          {query && (
            <InputGroupAddon align="inline-end">
              <Button type="button" size="icon-xs" variant="ghost" aria-label={t('清空搜索')}
                onClick={() => { onQuery(''); searchRef.current?.focus() }}>
                <X aria-hidden="true" className="size-3" />
              </Button>
            </InputGroupAddon>
          )}
        </InputGroup>
      </div>
    </div>
  )
}
