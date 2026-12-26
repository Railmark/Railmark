'use client'

import { ArrowDownWideNarrow, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { priorityLabel, requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import ui from '../dashboard/dashboard.module.scss'
import { groupRequirements } from '../requirement/requirement-list'
import { directions } from '../version/requirement-filters'
import { dateOptions, VersionExtraFilters } from '../version/version-extra-filters'
import { type VersionFilters } from '../version/version-list-state'
import { type ChangeFilter } from './pool-toolbar'
import styles from './pool-r3.module.scss'

export function PoolR3CollapseButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? t('展开左侧列表') : t('收起左侧列表')
  return (
    <button
      type="button"
      data-kind={collapsed ? 'expand' : 'collapse'}
      className={styles.r3CollapseBtn}
      aria-label={label}
      aria-expanded={!collapsed}
      title={label}
      onClick={onToggle}
    >
      {collapsed
        ? <ChevronsRight size={14} strokeWidth={1.75} aria-hidden />
        : <ChevronsLeft size={14} strokeWidth={1.75} aria-hidden />}
    </button>
  )
}

function summarizePopoverExtras(data: Workspace, filters: VersionFilters, hasIssues: boolean, actors: { id: number; displayName: string }[], squads: { id: number; name: string }[]) {
  const items: string[] = []
  if (filters.waiting) items.push(t('待产品确认'))
  if (filters.priority !== 'all') items.push(t('优先级 · ') + priorityLabel(filters.priority))
  if (filters.category !== 'all') items.push(requirementCategoryLabel(filters.category))
  if (filters.state !== 'open') items.push(filters.state === 'all' ? t('全部状态') : requirementStateLabel(filters.state))
  if (filters.dateStatus !== 'all') items.push(dateOptions.find(o => o.value === filters.dateStatus)?.label || t('计划日'))
  if (filters.actorId) items.push(filters.actorId === -1 ? t('未指派') : filters.actorId === -2 ? t('待认领关联') : (actors.find(a => a.id === filters.actorId)?.displayName || t('待核对')) + ' #' + filters.actorId)
  if (filters.squadId) items.push(filters.squadId === -1 ? t('未分配小队') : squads.find(s => s.id === filters.squadId)?.name || t('待核对小队'))
  if (filters.projectId) items.push(data.projects.find(p => p.id === filters.projectId)?.name || t('待核对项目'))
  if (filters.showIssues) items.push(hasIssues ? t('仅看 Git 异常') : t('仅看未合入分支'))
  return items
}

export function PoolR3Queue({
  data,
  groups,
  selected,
  versions,
  lines,
  summary,
  attention,
  hasIssues,
  byDate,
  onSort,
  hasRows,
  filters,
  onFilter,
  onRead,
  onCollapse,
  onClear,
  empty,
}: {
  data: Workspace
  groups: ReturnType<typeof groupRequirements>
  selected: number
  versions: { id: number; name: string }[]
  lines: { key: string; name: string }[]
  summary: ReturnType<typeof directions>
  attention: number
  hasIssues: boolean
  byDate: boolean
  onSort: (value: boolean) => void
  hasRows: boolean
  filters: VersionFilters
  onFilter: ChangeFilter
  onRead: (item: Requirement) => void
  onCollapse: () => void
  onClear: () => void
  empty: boolean
}) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const [expanded, setExpanded] = useState(Boolean(filters.query))
  const container = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const searchOpen = expanded || Boolean(filters.query)
  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const current = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, current + 1)

  useEffect(() => {
    if (expanded) requestAnimationFrame(() => inputRef.current?.focus())
  }, [expanded])

  useLayoutEffect(() => {
    if (selected) container.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, current])

  const popoverExtras = summarizePopoverExtras(data, filters, hasIssues, actors, squads)
  const activeVersion = versions.find(v => v.id === filters.targetVersionId)
  const versionLabel = filters.targetVersionId < 0
    ? t('版本')
    : activeVersion && activeVersion.id === 0
      ? activeVersion.name
      : activeVersion?.name.split(' ')[0] || t('待核对')
  const lineLabel = filters.direction === 'all'
    ? t('业务线')
    : lines.find(l => l.key === filters.direction)?.name || filters.direction

  function closeSearch() {
    if (filters.query) onFilter({ query: '' })
    setExpanded(false)
  }

  return (
    <aside className={styles.r3Queue} aria-label={t('需求队列')}>
      <div className={styles.r3QueueHead} data-searching={searchOpen || undefined}>
        <div className={styles.r3QueueHeadRow}>
          <button
            type="button"
            className={styles.r3SearchTrigger}
            aria-label={t('搜索需求池')}
            aria-expanded={searchOpen}
            title={t('搜索需求池')}
            onClick={() => setExpanded(true)}
          >
            <Search size={13} aria-hidden="true" />
          </button>
          <Select aria-label={t('按版本筛选')} value={String(filters.targetVersionId)} onValueChange={id => onFilter({ targetVersionId: +id })}>
            <SelectTrigger className={styles.r3FilterPill} data-active={filters.targetVersionId >= 0} data-kind="version">
              <SelectValue><span className="truncate" title={activeVersion?.name}>{versionLabel}</span></SelectValue>
            </SelectTrigger>
            <SelectContent className={ui.options}>
              {versions.map(v => <SelectItem key={v.id} value={String(v.id)} textValue={v.name}>{v.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select aria-label={t('按业务线筛选')} value={filters.direction} onValueChange={dir => onFilter({ direction: dir })}>
            <SelectTrigger className={styles.r3FilterPill} data-active={filters.direction !== 'all'} data-kind="line">
              <SelectValue><span className="truncate" title={lines.find(l => l.key === filters.direction)?.name}>{lineLabel}</span></SelectValue>
            </SelectTrigger>
            <SelectContent className={ui.options}>
              {lines.map(l => <SelectItem key={l.key} value={l.key} textValue={l.name}>{l.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className={styles.r3HeadIcons}>
            <VersionExtraFilters
              pool
              iconOnly
              activeSummary={popoverExtras.join(' · ')}
              directions={summary.list}
              hasUnassignedDirection={summary.hasUnassigned}
              attentionCount={attention}
              hasGitErrors={hasIssues}
              actors={actors}
              squads={squads}
              filters={filters}
              projects={data.projects}
              onFilter={onFilter}
              activeExtrasCount={popoverExtras.length}
              mobileExtraCount={popoverExtras.length}
            />
            {hasRows && (
              <Button
                type="button"
                size="icon-xs"
                variant={byDate ? 'secondary' : 'ghost'}
                className="size-[26px] rounded-full"
                aria-label={t('排序')}
                title={byDate ? t('按计划日排序（点击切换按优先级）') : t('按优先级排序（点击切换按计划日）')}
                onClick={() => onSort(!byDate)}
              >
                <ArrowDownWideNarrow aria-hidden="true" className="size-3.5" />
              </Button>
            )}
            <PoolR3CollapseButton collapsed={false} onToggle={onCollapse} />
          </div>
        </div>

        <div className={styles.r3SearchDrawer} data-open={searchOpen || undefined} aria-hidden={!searchOpen || undefined}>
          <Search size={13} aria-hidden="true" className="shrink-0 text-accent-soft-foreground" />
          <input
            ref={inputRef}
            type="text"
            tabIndex={searchOpen ? 0 : -1}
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
            tabIndex={searchOpen ? 0 : -1}
            className={styles.r3SearchClose}
            aria-label={filters.query ? t('清空搜索') : t('收起搜索')}
            title={filters.query ? t('清空搜索') : t('收起搜索')}
            onClick={closeSearch}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      </div>

      <ScrollArea className={styles.r3QueueScroll} viewportProps={{ ref: container, size: 0, className: styles.r3QueueViewport }}>
        {groups.map(group => {
          const isFolded = folded.has(group.key)
          const items = isFolded ? [] : group.items.slice(0, remaining)
          remaining -= items.length
          if (!items.length && !isFolded) return null
          return (
            <section key={group.key}>
              <button
                type="button"
                className={styles.r3Group}
                aria-expanded={!isFolded}
                onClick={() => {
                  const next = new Set(folded)
                  if (isFolded) next.delete(group.key)
                  else next.add(group.key)
                  setFolded(next)
                }}
              >
                <span className="flex min-w-0 items-center gap-1">
                  {isFolded ? <ChevronRight size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
                  <span className="truncate">{group.label}</span>
                </span>
                <span>{group.items.length}</span>
              </button>
              {items.map(item => (
                <article key={item.id} id={`requirement-${item.id}`}>
                  <button
                    type="button"
                    id={`requirement-link-${item.id}`}
                    aria-current={selected === item.id || undefined}
                    aria-label={`${t('审阅')} ${item.key} ${item.title}`}
                    className={styles.r3Row}
                    onClick={() => onRead(item)}
                    onKeyDown={event => {
                      if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
                      event.preventDefault()
                      const next = visible[visible.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1)]
                      if (!next) return
                      onRead(next)
                      requestAnimationFrame(() => document.getElementById('requirement-link-' + next.id)?.focus())
                    }}
                  >
                    <span className={styles.r3Dot} data-priority={item.priority} aria-hidden="true" />
                    <span className={styles.r3RowText}>
                      <span className={styles.r3RowKey}>{item.key}</span>
                      <span className={styles.r3RowTitle} title={item.title}>{item.title}</span>
                    </span>
                  </button>
                </article>
              ))}
            </section>
          )
        })}
        {remaining === 0 && visible.length > Math.max(limit, current + 1) && (
          <Button size="xs" variant="ghost" className="mt-1 w-full" onClick={() => setLimit(Math.max(limit, current + 1) + 50)}>
            {t('显示更多需求')}
          </Button>
        )}
        {!groups.length && (
          <div className="grid min-h-32 place-content-center justify-items-center gap-2 text-xs text-muted">
            {empty ? t('需求池还是空的') : <><span>{t('没有符合条件的需求')}</span><Button size="xs" variant="outline" onClick={onClear}>{t('清除筛选')}</Button></>}
          </div>
        )}
      </ScrollArea>
    </aside>
  )
}
