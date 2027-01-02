'use client'

import { Search, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import type { PageArchetype } from '@/lib/page-archetype'
import { type ListPane, SeamlessPaneToggle } from '../shared/list-detail-split'
import type { WorkItem } from './my-work-model'
import styles from './my-work.module.scss'

const pageSize = 40

export function MyWorkQueue({
  pane,
  archetype = 'studio',
  filterTabs,
  items,
  selectedId,
  query,
  hasActiveFilter,
  onQueryChange,
  onClearFilter,
  onSelect,
}: {
  pane: ListPane
  archetype?: PageArchetype
  filterTabs?: ReactNode
  items: WorkItem[]
  selectedId?: string
  query: string
  hasActiveFilter: boolean
  onQueryChange: (value: string) => void
  onClearFilter: () => void
  onSelect: (id: string) => void
}) {
  const [limit, setLimit] = useState(pageSize)
  useEffect(() => { setLimit(pageSize) }, [query, hasActiveFilter])

  const visible = items.slice(0, limit)
  const pendingItems = visible.filter(item => item.kind === 'collab_gate' || item.kind === 'handoff')
  const reqItems = visible.filter(item => item.kind === 'requirement')

  function renderRow(item: WorkItem) {
    const selected = item.id === selectedId
    return (
      <button
        key={item.id}
        type="button"
        className={styles.queueRow}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect(item.id)}
      >
        <span className={styles.queueRowTop}>
          <span className={styles.queueRowLeft}>
            <span className={styles.workBadge} data-tone={item.badgeTone}>{item.badge}</span>
            <span className={styles.workKey}>{item.key}</span>
          </span>
          {item.metaRight ? (
            <OverflowTip className={styles.queueMetaRight}>{item.metaRight}</OverflowTip>
          ) : null}
        </span>
        <OverflowTip className={styles.queueTitle}>{item.title}</OverflowTip>
      </button>
    )
  }

  return (
    <div className={styles.queuePane} data-archetype={archetype}>
      <div className={styles.queueInner}>
        <div className={styles.queueHead}>
          <label className={styles.searchCapsule}>
            <Search className="size-3.5 shrink-0 text-muted" aria-hidden="true" />
            <input
              type="search"
              value={query}
              aria-label={t('筛选事项、编号或分支…')}
              placeholder={t('筛选事项、编号或分支…')}
              onChange={event => onQueryChange(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                className={styles.searchClear}
                aria-label={t('清空筛选')}
                onClick={() => onQueryChange('')}
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </label>
          {archetype === 'studio' && !pane.collapsed ? <SeamlessPaneToggle pane={pane} /> : null}
        </div>
        {filterTabs ? <div className={styles.subFilterBar}>{filterTabs}</div> : null}

        <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ className: styles.queueScroll }}>
          {items.length === 0 ? (
            <div className={styles.queueEmpty}>
              <p className={styles.queueEmptyTitle}>
                {hasActiveFilter ? t('无匹配事项') : t('当前无待处理或进行中事项')}
              </p>
              <p className={styles.queueEmptyBody}>
                {hasActiveFilter
                  ? t('暂无符合条件的事项，可清空关键词或切换顶部筛选。')
                  : t('已全部清空，可前往需求池认领新需求或查看版本排期。')}
              </p>
              {hasActiveFilter ? (
                <button type="button" className={styles.clearFilterBtn} onClick={onClearFilter}>
                  {t('清空筛选')}
                </button>
              ) : null}
            </div>
          ) : (
            <div className={styles.queueGroups}>
              {pendingItems.length > 0 ? (
                <div className={styles.queueGroup}>
                  <div className={styles.groupHead}>
                    <span>{t('待我处理')}</span>
                    <span className={styles.groupCount}>{pendingItems.length}</span>
                  </div>
                  <div className={styles.groupList}>{pendingItems.map(renderRow)}</div>
                </div>
              ) : null}

              {reqItems.length > 0 ? (
                <div className={styles.queueGroup}>
                  <div className={styles.groupHead}>
                    <span>{t('负责与跟进')}</span>
                    <span className={styles.groupCount}>{reqItems.length}</span>
                  </div>
                  <div className={styles.groupList}>{reqItems.map(renderRow)}</div>
                </div>
              ) : null}

              {items.length > limit ? (
                <div className="flex justify-center py-2">
                  <Button size="xs" variant="ghost" className="rounded-full" onClick={() => setLimit(n => n + pageSize)}>
                    {t('加载更多')} ({items.length - limit})
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </ScrollArea>
      </div>
    </div>
  )
}
