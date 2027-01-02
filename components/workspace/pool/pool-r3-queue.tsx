'use client'

import type { PoolOrder } from './use-pool-rows'
import { ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { groupRequirements } from '../requirement/requirement-list'
import { directions } from '../version/requirement-filters'
import { type VersionFilters } from '../version/version-list-state'
import { PoolQueueHeader, type ChangeFilter } from './pool-toolbar'
import { buildSubIssueMap } from '@/lib/workspace-data'
import { PoolTicket, useQueueBots } from './pool-queue-ticket'
import { QueueEmpty } from './queue-search'
import { useQueuePosition } from './use-queue-position'
import styles from './pool-r3.module.scss'

export function PoolR3CollapseButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? t('展开左侧列表') : t('收起左侧列表')
  return (
    <Tip content={label}>
      <button
        type="button"
        data-kind={collapsed ? 'expand' : 'collapse'}
        className={styles.r3CollapseBtn}
        aria-label={label}
        aria-expanded={!collapsed}
        onClick={onToggle}
      >
        {collapsed
          ? <ChevronsRight size={14} strokeWidth={1.75} aria-hidden />
          : <ChevronsLeft size={14} strokeWidth={1.75} aria-hidden />}
      </button>
    </Tip>
  )
}

export function PoolR3Queue({
  data,
  groups,
  selected,
  summary,
  attention,
  hasIssues,
  order,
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
  summary: ReturnType<typeof directions>
  attention: number
  hasIssues: boolean
  order: PoolOrder
  onSort: (value: PoolOrder) => void
  hasRows: boolean
  filters: VersionFilters
  onFilter: ChangeFilter
  onRead: (item: Requirement) => void
  onCollapse: () => void
  onClear: () => void
  empty: boolean
}) {
  const bots = useQueueBots()
  const children = useMemo(() => buildSubIssueMap(data.requirements), [data.requirements])
  const versions = useMemo(() => new Map(data.versions.map(v => [v.id, v])), [data.versions])
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const current = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, current + 1)

  const { ref, onScroll, onWheel } = useQueuePosition(filters, selected, current)

  return (
    <aside className={styles.r3Queue} aria-label={t('需求队列')}>
      <PoolQueueHeader floating data={data} filters={filters} onFilter={onFilter} summary={summary}
        attention={attention} hasIssues={hasIssues} order={order} onSort={onSort} showSort={hasRows}
        listToggle={hasRows && <PoolR3CollapseButton collapsed={false} onToggle={onCollapse} />} />

      <ScrollArea className={styles.r3QueueScroll} onWheel={onWheel} viewportProps={{ ref, onScroll, size: 0, className: styles.r3QueueViewport }}>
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
                    <PoolTicket item={item} version={versions.get(item.versionId)}
                      subIssues={children.get(item.id)} bot={bots.get(item.id)} />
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
        {!groups.length && <QueueEmpty filters={filters} empty={empty} onClear={onClear} onFilter={onFilter} />}
      </ScrollArea>
    </aside>
  )
}
