'use client'

import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Search, X } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import ui from '../dashboard/dashboard.module.scss'
import { groupRequirements } from '../requirement/requirement-list'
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

export function PoolR3Queue({
  groups,
  selected,
  versions,
  lines,
  filters,
  onFilter,
  onRead,
  onCollapse,
  onClear,
  empty,
}: {
  groups: ReturnType<typeof groupRequirements>
  selected: number
  versions: { id: number; name: string }[]
  lines: { key: string; name: string }[]
  filters: VersionFilters
  onFilter: ChangeFilter
  onRead: (item: Requirement) => void
  onCollapse: () => void
  onClear: () => void
  empty: boolean
}) {
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const container = useRef<HTMLDivElement>(null)
  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const current = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, current + 1)

  useLayoutEffect(() => {
    if (selected) container.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected, current])

  const activeVersion = versions.find(v => v.id === filters.targetVersionId)
  const versionLabel = filters.targetVersionId < 0
    ? t('版本')
    : activeVersion && activeVersion.id === 0
      ? activeVersion.name
      : activeVersion?.name.split(' ')[0] || t('待核对')
  const lineLabel = filters.direction === 'all'
    ? t('业务线')
    : lines.find(l => l.key === filters.direction)?.name || filters.direction

  return (
    <aside className={styles.r3Queue} aria-label={t('需求队列')}>
      <div className={styles.r3QueueHead}>
        <Select aria-label={t('按版本筛选')} value={String(filters.targetVersionId)} onValueChange={id => onFilter({ targetVersionId: +id })}>
          <SelectTrigger className={styles.r3FilterPill} data-active={filters.targetVersionId >= 0}>
            <SelectValue><span className="truncate">{versionLabel}</span></SelectValue>
          </SelectTrigger>
          <SelectContent className={ui.options}>
            {versions.map(v => <SelectItem key={v.id} value={String(v.id)} textValue={v.name}>{v.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select aria-label={t('按业务线筛选')} value={filters.direction} onValueChange={dir => onFilter({ direction: dir })}>
          <SelectTrigger className={styles.r3FilterPill} data-active={filters.direction !== 'all'}>
            <SelectValue><span className="truncate">{lineLabel}</span></SelectValue>
          </SelectTrigger>
          <SelectContent className={ui.options}>
            {lines.map(l => <SelectItem key={l.key} value={l.key} textValue={l.name}>{l.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="ms-auto">
          <PoolR3CollapseButton collapsed={false} onToggle={onCollapse} />
        </span>
      </div>

      <label className={styles.r3Search}>
        <Search size={12} aria-hidden="true" className="shrink-0 text-muted" />
        <input
          type="text"
          aria-label={t('搜索需求池')}
          placeholder={t('搜索需求…')}
          value={filters.query}
          onChange={e => onFilter({ query: e.target.value })}
          onKeyDown={e => {
            if (e.key === 'Escape' && filters.query) {
              e.stopPropagation()
              onFilter({ query: '' })
            }
          }}
        />
        {filters.query && (
          <button type="button" aria-label={t('清空搜索')} className={styles.r3SearchClear} onClick={() => onFilter({ query: '' })}>
            <X size={11} aria-hidden="true" />
          </button>
        )}
      </label>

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
