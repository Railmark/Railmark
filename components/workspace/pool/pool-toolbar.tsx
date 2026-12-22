import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowDownWideNarrow, ChevronLeft, Layers, ListChecks, Package, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import type { Workspace } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import ui from '../dashboard/dashboard.module.scss'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { directions } from '../version/requirement-filters'
import { dateOptions, VersionExtraFilters } from '../version/version-extra-filters'
import { poolFilters, type VersionFilters } from '../version/version-list-state'
import styles from './pool.module.scss'
import queueStyles from './pool-queue.module.scss'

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
  const { targetVersionId, direction, waiting, priority, category, dateStatus, actorId, projectId, squadId, showIssues, state } = filters
  const extras: [string, Partial<VersionFilters>][] = []
  if (waiting) extras.push([t('待产品确认'), { waiting: false }])
  if (priority !== 'all') extras.push([t('优先级 · ') + priorityLabel(priority), { priority: 'all' }])
  if (category !== 'all') extras.push([requirementCategoryLabel(category), { category: 'all' }])
  if (state !== 'open') extras.push([state === 'all' ? t('全部状态') : requirementStateLabel(state), { state: 'open' }])
  if (dateStatus !== 'all') extras.push([dateOptions.find(o => o.value === dateStatus)?.label || t('计划日'), { dateStatus: 'all' }])
  if (actorId) extras.push([actorId === -1 ? t('未指派') : actorId === -2 ? t('待认领关联') :
    (actors.find(a => a.id === actorId)?.displayName || t('待核对')) + ' #' + actorId, { actorId: 0 }])
  if (squadId) extras.push([squadId === -1 ? t('未分配小队') : squads.find(s => s.id === squadId)?.name || t('待核对小队'), { squadId: 0 }])
  if (projectId) extras.push([data.projects.find(p => p.id === projectId)?.name || t('待核对项目'), { projectId: 0 }])
  if (showIssues) extras.push([hasIssues ? t('仅看 Git 异常') : t('仅看未合入分支'), { showIssues: false }])
  const lines = [{ key: 'all', name: t('全部业务线') }, ...summary.list,
    ...(summary.hasUnassigned ? [{ key: UNASSIGNED_DIRECTION, name: t('未归属业务线') }] : [])]
  const versions = [{ id: -1, name: t('全部版本') }, { id: 0, name: t('待排期') }, ...data.versions]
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

export function PoolQueueHeader({ data, filters, onFilter, summary, attention, hasIssues, reading, byDate, onSort, showSort, listToggle }: FilterContext & {
  reading: boolean, byDate: boolean, onSort: (value: boolean) => void, showSort?: boolean, listToggle?: ReactNode
}) {
  const { actors, squads, extras, lines, versions, version, targetVersionId, direction } = usePoolFilterModel({ data, filters, onFilter, summary, attention, hasIssues })
  const [expanded, setExpanded] = useState(Boolean(filters.query))
  const inputRef = useRef<HTMLInputElement>(null)
  const open = expanded || Boolean(filters.query)
  const lineName = direction === 'all' ? t('业务线') : (lines.find(l => l.key === direction)?.name || direction)
  const versionLabel = targetVersionId < 0 ? t('版本') : version && version.id === 0 ? version.name : version?.name.split(' ')[0] || t('待核对')
  // Direction already renders inline in the 44px queue header pill; count only popover-level filters in the icon badge.
  const popoverExtras = extras.filter(([, patch]) => !('direction' in patch))
  const activeSummary = popoverExtras.map(([name]) => name).join(' · ')

  useEffect(() => {
    if (expanded) requestAnimationFrame(() => inputRef.current?.focus())
  }, [expanded])

  function closeSearch() {
    if (filters.query) onFilter({ query: '' })
    setExpanded(false)
  }

  return (
    <div className={styles.queueTop} data-reading={reading}>
      <div className={queueStyles.queueHead} data-searching={open || undefined}>
        <div className={queueStyles.queueHeadRow}>
          <button
            type="button"
            className={queueStyles.searchTrigger}
            aria-label={t('搜索需求池')}
            aria-expanded={open}
            title={t('搜索需求池')}
            onClick={() => setExpanded(true)}
          >
            <Search size={13} aria-hidden="true" />
          </button>
          <Select aria-label={t('按版本筛选')} value={String(targetVersionId)} onValueChange={id => onFilter({ targetVersionId: +id })}>
            <SelectTrigger className={queueStyles.compactFilter} data-active={targetVersionId >= 0}>
              <SelectValue className={queueStyles.compactFilterValue}>
                <span className="truncate" title={version?.name}>{versionLabel}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className={ui.options}>{versions.map(v => <SelectItem value={String(v.id)} key={v.id} textValue={v.name}>{v.name}</SelectItem>)}</SelectContent>
          </Select>
          <Select aria-label={t('按业务线筛选')} value={direction} onValueChange={dir => onFilter({ direction: dir })}>
            <SelectTrigger className={queueStyles.compactFilter} data-active={direction !== 'all'}>
              <SelectValue className={queueStyles.compactFilterValue}>
                <span className="truncate" title={lines.find(l => l.key === direction)?.name}>{lineName}</span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent className={ui.options}>{lines.map(l => <SelectItem value={l.key} key={l.key} textValue={l.name}>{l.name}</SelectItem>)}</SelectContent>
          </Select>
          <div className={queueStyles.queueHeadIcons}>
            <VersionExtraFilters pool iconOnly activeSummary={activeSummary} directions={summary.list} hasUnassignedDirection={summary.hasUnassigned}
              attentionCount={attention} hasGitErrors={hasIssues} actors={actors} squads={squads} filters={filters}
              projects={data.projects} onFilter={onFilter} activeExtrasCount={popoverExtras.length} mobileExtraCount={popoverExtras.length} />
            {showSort && (
              <Button
                type="button"
                size="icon-xs"
                variant={byDate ? 'secondary' : 'ghost'}
                className="size-7 rounded-full"
                aria-label={t('排序')}
                title={byDate ? t('按计划日排序（点击切换按优先级）') : t('按优先级排序（点击切换按计划日）')}
                onClick={() => onSort(!byDate)}
              >
                <ArrowDownWideNarrow aria-hidden="true" className="size-3.5" />
              </Button>
            )}
            {listToggle}
          </div>
        </div>

        <div className={queueStyles.searchDrawer} data-open={open || undefined} aria-hidden={!open || undefined}>
          <Search size={13} aria-hidden="true" className="shrink-0 text-accent-soft-foreground" />
          <input
            ref={inputRef}
            type="text"
            tabIndex={open ? 0 : -1}
            aria-label={t('搜索需求池')}
            placeholder={t('搜索编号、需求或经办人')}
            value={filters.query}
            onChange={e => onFilter({ query: e.target.value })}
            onKeyDown={e => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                closeSearch()
              }
            }}
          />
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            className={queueStyles.searchClose}
            aria-label={filters.query ? t('清空搜索') : t('收起搜索')}
            title={filters.query ? t('清空搜索') : t('收起搜索')}
            onClick={closeSearch}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  )
}

export function PoolToolbar({ data, filters, onFilter, onView, summary, attention, hasIssues, onCreate, draft, composing,
  batch, selected, onBatch, canBatch, readOnly, reading, showFilterBar }: FilterContext & {
  onView: (view: View) => void, onCreate: () => void, draft: boolean, composing: boolean,
  reading: boolean, batch: boolean, selected: number, onBatch: () => void, canBatch: boolean, readOnly: boolean,
  showFilterBar: boolean
}) {
  const { actors, squads, extras, lines, versions, version, targetVersionId, direction } = usePoolFilterModel({ data, filters, onFilter, summary, attention, hasIssues })
  const hasHeader = useHasWorkspaceHeader()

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
      {!batch && (!readOnly || draft) && <Button type="button" size="xs" variant={composing ? 'secondary' : 'default'}
        aria-keyshortcuts="c" onClick={onCreate}>
        {composing ? <><ChevronLeft aria-hidden />{t('收起并保留草稿')}</> : <><Plus aria-hidden />{draft ? t('继续新建') : t('新建需求')}</>}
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
                <span className="truncate" title={version?.name}>{version && version.id <= 0 ? version.name : version?.name.split(' ')[0] || t('待核对')}</span>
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
          <VersionExtraFilters pool directions={summary.list} hasUnassignedDirection={summary.hasUnassigned}
            attentionCount={attention} hasGitErrors={hasIssues} actors={actors} squads={squads} filters={filters}
            projects={data.projects} onFilter={onFilter} activeExtrasCount={extras.length} mobileExtraCount={extras.length} />
        </div>
      </div>
      <PoolExtraChips extras={extras} filters={filters} onFilter={onFilter} reading={reading} />
    </>}
  </>
}
