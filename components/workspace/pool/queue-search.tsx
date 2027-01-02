'use client'

import { Search, X } from 'lucide-react'
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { VersionFilters } from '../version/version-list-state'
import styles from './pool-queue.module.scss'

type SearchProps = { filters: VersionFilters, onFilter: (patch: Partial<VersionFilters>) => void }

export function SearchScope({ filters, onFilter }: SearchProps) {
  if (!filters.query.trim() || filters.state === 'all') return null
  const state = filters.state === 'open' ? t('未完成') : requirementStateLabel(filters.state)
  return <>
    <span>{t('当前只搜索「{0}」的需求和子任务。', state)}</span>
    <Button type="button" size="xs" variant="outline" onClick={() => onFilter({ state: 'all' })}>
      {t('在全部状态中搜索')}
    </Button>
  </>
}

export function QueueEmpty({ filters, onFilter, empty, onClear }: SearchProps & { empty: boolean, onClear: () => void }) {
  return (
    <div className={styles.empty} role="status">
      {empty ? t('需求池还是空的') : <>
        <span className="font-medium text-foreground">{t('没有符合条件的需求')}</span>
        <SearchScope filters={filters} onFilter={onFilter} />
        <Button type="button" size="xs" variant="ghost" onClick={onClear}>{t('清除筛选')}</Button>
      </>}
    </div>
  )
}

export function QueueSearch({ anchor, query, onFilter, children, controls, active, onMore, floating }: {
  anchor: RefObject<HTMLDivElement | null>
  query: string
  onFilter: (patch: Partial<VersionFilters>) => void
  children: ReactNode
  controls: ReactNode
  active: [string, Partial<VersionFilters>][]
  onMore: () => void
  floating?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [composing, setComposing] = useState<string>()
  const more = active.slice(2)
  return (
    <div className={styles.queueTools} data-floating={floating || undefined}>
      <div className={styles.queueHead}>
        <div ref={anchor} className={styles.searchField}>
          <Search size={14} aria-hidden />
          <input ref={input} type="text" aria-label={t('搜索需求池')} placeholder={t('搜索需求、编号或负责人')}
            value={composing ?? query}
            onCompositionStart={e => setComposing(e.currentTarget.value)}
            onCompositionEnd={e => { setComposing(undefined); onFilter({ query: e.currentTarget.value }) }}
            onChange={e => {
              if ((e.nativeEvent as InputEvent).isComposing) setComposing(e.target.value)
              else onFilter({ query: e.target.value })
            }}
            onKeyDown={e => {
              if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
              e.stopPropagation()
              e.currentTarget.blur()
            }} />
          {query && <button type="button" className={styles.searchClose} aria-label={t('清空搜索')}
            onClick={() => { onFilter({ query: '' }); input.current?.focus({ preventScroll: true }) }}>
            <X size={12} aria-hidden />
          </button>}
          <span className={styles.divider} aria-hidden />
          {children}
        </div>
        {controls}
      </div>
      {active.length > 0 && <div className={styles.conditions}>
        {active.slice(0, 2).map(([label, patch]) =>
          <Tip key={Object.keys(patch)[0]} content={label}>
            <button type="button" aria-label={t('移除筛选：{0}', label)}
              onClick={() => { onFilter(patch); input.current?.focus({ preventScroll: true }) }}>
              <span className="truncate">{label}</span><X size={12} aria-hidden />
            </button>
          </Tip>)}
        {more.length > 0 && <Tip content={more.map(([name]) => name).join(' · ')}>
          <button type="button" className={styles.more} aria-label={t('查看其余 {0} 项筛选', more.length)}
            onClick={onMore}>+{more.length}</button>
        </Tip>}
      </div>}
    </div>
  )
}
