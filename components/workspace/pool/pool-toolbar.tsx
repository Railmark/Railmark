import { ScrollViewport } from '@/components/ui/scroll-area'
import { PoolCounts, PoolTypeFilter } from './pool-type-filter'
import { QueueSearch, SearchScope } from './queue-search'
import { t } from '@/lib/i18n'
import { ArrowDownWideNarrow, FilePenLine, Layers, ListChecks, Package, Plus, Search, X } from 'lucide-react'
import { useContext, useRef, useState, type ReactNode } from 'react'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { PoolOrder } from './use-pool-rows'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import type { Workspace } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { OverflowTip } from '@/components/ui/tip'
import ui from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { directions } from '../version/requirement-filters'
import { dateOptions, VersionExtraFilters } from '../version/version-extra-filters'
import { poolFilters, type VersionFilters } from '../version/version-list-state'
import styles from './pool.module.scss'

export const views = { get list() { return t('评审队列') }, get board() { return t('状态看板') }, get calendar() { return t('日历') } }
export type View = keyof typeof views
export type ChangeFilter = (patch: Partial<VersionFilters>) => void

interface FilterContext {
  data: Workspace
  filters: VersionFilters
  onFilter: ChangeFilter
  summary: ReturnType<typeof directions>
  attention: number
  hasIssues: boolean
}

function usePoolFilterModel({ data, filters, summary, hasIssues }: FilterContext) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const { targetVersionId, direction, waiting, priority, dateStatus, actorId, projectId, squadId, showIssues, state } = filters
  const extras: [string, Partial<VersionFilters>][] = []
  if (waiting) extras.push([t('待产品确认'), { waiting: false }])
  if (priority !== 'all') extras.push([t('优先级 · ') + priorityLabel(priority), { priority: 'all' }])
  if (state !== 'open') extras.push([state === 'all' ? t('全部状态') : requirementStateLabel(state), { state: 'open' }])
  if (dateStatus !== 'all') extras.push([dateOptions.find(o => o.value === dateStatus)?.label || t('计划日'), { dateStatus: 'all' }])
  if (actorId) extras.push([actorId === -1 ? t('未指派') : actorId === -2 ? t('待认领关联') :
    (actors.find(a => a.id === actorId)?.displayName || t('待核对')) + ' #' + actorId, { actorId: 0 }])
  if (squadId) extras.push([squadId === -1 ? t('未分配小队') : squads.find(s => s.id === squadId)?.name || t('待核对小队'), { squadId: 0 }])
  if (projectId) extras.push([data.projects.find(p => p.id === projectId)?.name || t('待核对项目'), { projectId: 0 }])
  if (showIssues) extras.push([hasIssues ? t('仅看 Git 异常') : t('仅看未合入分支'), { showIssues: false }])
  const lines = [{ key: 'all', name: t('全部业务线') }, ...summary.list,
    ...(summary.hasUnassigned ? [{ key: UNASSIGNED_DIRECTION, name: t('未归属业务线') }] : [])]
  const versions = [{ id: -1, name: t('全部版本') }, { id: 0, name: t('未入版') }, ...data.versions]
  const version = versions.find(v => v.id === targetVersionId)
  if (direction !== 'all') extras.push([t('业务线 · ') + (lines.find(l => l.key === direction)?.name || direction), { direction: 'all' }])
  return { actors, squads, extras, lines, versions, version, targetVersionId, direction }
}

function PoolExtraChips({ extras, filters, onFilter, compact, reading }: {
  extras: [string, Partial<VersionFilters>][], filters: VersionFilters, onFilter: ChangeFilter, compact?: boolean, reading?: boolean
}) {
  if (!extras.length) return null
  return (
    <ScrollViewport orientation="horizontal" size={4} className={compact ? styles.queueChips : styles.compositeChips} data-reading={reading}>
      {extras.map(([name, patch]) => <Button key={Object.keys(patch)[0]} size="xs" variant="secondary"
        aria-label={t('清除') + name} onClick={() => onFilter(patch)}>{name}<X aria-hidden /></Button>)}
      {extras.length > 1 && <Button size="xs" variant="ghost" onClick={() => onFilter({ ...poolFilters, viewMode: filters.viewMode })}>{t('重置')}</Button>}
    </ScrollViewport>
  )
}

export function PoolQueueHeader({ reading, order, onSort, showSort, listToggle, floating, ...context }: FilterContext & {
  reading?: boolean, order: PoolOrder, onSort: (value: PoolOrder) => void, showSort?: boolean, listToggle?: ReactNode, floating?: boolean
}) {
  const { filters, onFilter, data, summary, attention, hasIssues } = context
  const { actors, squads, extras, lines, versions, version, targetVersionId, direction } = usePoolFilterModel(context)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const active = extras.filter(([, patch]) => !('direction' in patch || 'state' in patch))
  if (direction !== 'all') active.unshift([lines.find(l => l.key === direction)?.name || direction, { direction: 'all' }])
  if (targetVersionId >= 0) active.unshift([version?.name || t('待核对'), { targetVersionId: -1 }])

  return (
    <div className={styles.queueTop} data-reading={reading}>
      <QueueSearch anchor={anchor} floating={floating} query={filters.query} onFilter={onFilter} active={active} onMore={() => setOpen(true)}
        controls={<>
          {showSort && <Select aria-label={t('排序')} value={order} className={styles.order}
            onValueChange={value => onSort(value as PoolOrder)}>
            <SelectTrigger aria-label={t('排序')} data-active={order !== 'priority'}
              title={order === 'date' ? t('计划日从早到晚') : order === 'state' ? t('需求状态') : t('优先级从高到低')}>
              <ArrowDownWideNarrow size={14} aria-hidden />
            </SelectTrigger>
            <SelectContent align="end" className="min-w-40">
              <SelectItem value="priority">{t('优先级从高到低')}</SelectItem>
              <SelectItem value="date">{t('计划日从早到晚')}</SelectItem>
              <SelectItem value="state">{t('需求状态')}</SelectItem>
            </SelectContent>
          </Select>}
          {listToggle}
        </>}>
        <VersionExtraFilters pool iconOnly queue={{ versions, lines, open, setOpen, anchor }}
          activeSummary={active.map(([name]) => name).join(' · ')}
          directions={summary.list} hasUnassignedDirection={summary.hasUnassigned}
          attentionCount={attention} hasGitErrors={hasIssues} actors={actors} squads={squads} filters={filters}
          projects={data.projects} onFilter={onFilter} activeExtrasCount={active.length} mobileExtraCount={active.length} />
      </QueueSearch>
      <PoolTypeFilter compact state={filters.state} category={filters.category} onFilter={onFilter} />
    </div>
  )
}

export function PoolToolbar({ data, filters, onFilter, onView, summary, attention, hasIssues, onCreate, onResume, draft, composing,
  batch, selected, onBatch, canBatch, readOnly, reading, showFilterBar }: FilterContext & {
  onView: (view: View) => void, onCreate: () => void, onResume: () => void, draft: number, composing: boolean,
  reading: boolean, batch: boolean, selected: number, onBatch: () => void, canBatch: boolean, readOnly: boolean,
  showFilterBar: boolean
}) {
  const { actors, squads, extras, lines, versions, version, targetVersionId, direction } = usePoolFilterModel({ data, filters, onFilter, summary, attention, hasIssues })
  const hasHeader = useHasWorkspaceHeader()
  const counts = useContext(PoolCounts)

  const tabsNode = (
    <Tabs className={ui.views} variant="secondary" value={filters.viewMode} onValueChange={key => onView(key as View)}>
      <TabsList aria-label={t('需求池视图')} className={ui.tabs}>
        {Object.entries(views).map(([key, label]) => <TabsTrigger value={key} key={key} className={ui.tab}>
          <span className={ui.tabLabel}>{label}</span>
        </TabsTrigger>)}
      </TabsList>
    </Tabs>
  )

  const actionsNode = (
    <>
      {!composing && (canBatch || batch || selected > 0) &&
        <Button type="button" variant={batch ? 'outline' : 'secondary'} size="xs" onClick={onBatch}>
          {batch ? <><X aria-hidden />{t('退出批量调整')}</> : <><ListChecks aria-hidden />{selected ? t('继续调整 ') + selected : t('批量调整')}</>}
        </Button>}
      {!composing && !batch && draft > 0 && <Button type="button" size="xs" variant="ghost" onClick={onResume}
        title={t('继续新建')} aria-label={t('继续新建')}><FilePenLine aria-hidden />{t('草稿 {0}', draft)}</Button>}
      {!composing && !batch && !readOnly && <Button type="button" size="xs" aria-keyshortcuts="c" onClick={onCreate}>
        <Plus aria-hidden />{t('新建需求')}
      </Button>}
    </>
  )

  return <>
    {hasHeader
      ? <WorkspaceHeaderSlot tabs={tabsNode} actions={actionsNode} />
      : <header className={ui.tools} data-reading={reading}>
          {tabsNode}
          <div className={styles.controls}><div className={styles.actions}>{actionsNode}</div></div>
        </header>}
    {showFilterBar && <>
      <div className={styles.compositeBar} data-reading={reading}>
        <div className={styles.compositeLeft}>
          <label className={styles.search}><Search size={13} aria-hidden />
            <input type="text" aria-label={t('搜索需求池')} placeholder={t('搜索编号、需求或经办人')} value={filters.query}
              onChange={e => onFilter({ query: e.target.value })} />
            {filters.query && <button type="button" aria-label={t('清空搜索')} onClick={() => onFilter({ query: '' })}><X size={14} /></button>}
          </label>
          <Select aria-label={t('按版本筛选')} value={String(targetVersionId)} onValueChange={id => onFilter({ targetVersionId: +id })}>
            <SelectTrigger className={ui.filter} data-active={targetVersionId >= 0}>
              <Package size={13} aria-hidden /><SelectValue className={ui.filterValue}>
                <OverflowTip className="truncate" text={version?.name}>{version && version.id <= 0 ? version.name : version?.name.split(' ')[0] || t('待核对')}</OverflowTip>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className={ui.options}>{versions.map(v => <SelectItem value={String(v.id)} key={v.id} textValue={v.name}>{v.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select aria-label={t('按业务线筛选')} className={styles.lineFilter} value={direction} onValueChange={dir => onFilter({ direction: dir })}>
            <SelectTrigger className={ui.filter} data-active={direction !== 'all'}>
              <Layers size={13} aria-hidden /><SelectValue className={ui.filterValue} />
            </SelectTrigger>
            <SelectContent className={ui.options}>{lines.map(l => <SelectItem value={l.key} key={l.key} textValue={l.name}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
          <PoolTypeFilter category={filters.category} onFilter={onFilter} />
          <VersionExtraFilters pool directions={summary.list} hasUnassignedDirection={summary.hasUnassigned}
            attentionCount={attention} hasGitErrors={hasIssues} actors={actors} squads={squads} filters={filters}
            projects={data.projects} onFilter={onFilter} activeExtrasCount={extras.length} mobileExtraCount={extras.length} />
        </div>
      </div>
      <PoolExtraChips extras={extras} filters={filters} onFilter={onFilter} reading={reading} />
      {filters.query.trim() && data.requirements.length > 0 && !counts.get(filters.category) && (
        <div className={styles.frameNotice} role="status">
          <span className="font-medium text-foreground">{t('没有符合条件的需求')}</span>
          <SearchScope filters={filters} onFilter={onFilter} />
        </div>
      )}
    </>}
  </>
}
