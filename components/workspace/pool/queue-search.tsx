'use client'

import { Search, X } from 'lucide-react'
import { useRef, useState, type ReactNode, type RefObject } from 'react'
import { t } from '@/lib/i18n'
import type { VersionFilters } from '../version/version-list-state'
import styles from './pool-queue.module.scss'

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
          <input ref={input} type="text" aria-label={t('搜索需求池')} placeholder={t('搜索需求或编号')}
            title={t('搜索编号、需求或经办人')} value={composing ?? query}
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
          <button type="button" key={Object.keys(patch)[0]} title={label} aria-label={t('移除筛选：{0}', label)}
            onClick={() => { onFilter(patch); input.current?.focus({ preventScroll: true }) }}>
            <span className="truncate">{label}</span><X size={12} aria-hidden />
          </button>)}
        {more.length > 0 && <button type="button" className={styles.more} aria-label={t('查看其余 {0} 项筛选', more.length)}
          title={more.map(([name]) => name).join(' · ')} onClick={onMore}>+{more.length}</button>}
      </div>}
    </div>
  )
}
