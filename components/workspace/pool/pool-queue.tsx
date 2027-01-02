import { t } from '@/lib/i18n'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Requirement, Version } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tip } from '@/components/ui/tip'
import { groupRequirements } from '../requirement/requirement-list'
import { RequirementSelection, type Selection } from '../requirement/requirement-selection'
import { PoolTicket, useQueueBots } from './pool-queue-ticket'
import { updateBatchSelection } from './pool-batch-selection'
import { QueueEmpty } from './queue-search'
import type { VersionFilters } from '../version/version-list-state'
import { useQueuePosition } from './use-queue-position'
import styles from './pool-queue.module.scss'

export function PoolQueue({ filters, onFilter, groups, versions, childrenById, selection, onSelectAll, selected, onRead, onOpen,
  onClear, empty }: {
  filters: VersionFilters, onFilter: (patch: Partial<VersionFilters>) => void,
  groups: ReturnType<typeof groupRequirements>, versions: Map<number, Version>, childrenById: Map<number, Requirement[]>,
  selection?: Selection & { resultCount: number }, onSelectAll: (ids: number[]) => void, selected: number, onRead: (item: Requirement) => void,
  onOpen: (item: Requirement) => void, onClear: () => void, empty: boolean
}) {
  const bots = useQueueBots()
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const all = groups.flatMap(g => g.items).filter(r => versions.get(r.versionId)?.state !== 'released').map(r => r.id)
  const current = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, current + 1)
  const { ref, onScroll, onWheel } = useQueuePosition(filters, selected, current)
  const checked = all.length > 0 && all.every(id => selection?.ids.has(id))
  function toggleAll() {
    // Children can be checked individually. Clearing the results also clears those explicit picks.
    const scope = checked ? all.flatMap(id => [id, ...(childrenById.get(id) ?? []).map(child => child.id)]) : all
    onSelectAll([...updateBatchSelection(selection?.ids, scope, !checked)])
  }
  return <ScrollArea className={styles.queue} onWheel={onWheel} viewportProps={{ ref, onScroll, role: 'region', 'aria-label': t('需求队列'),
    size: 0, className: styles.queueViewport }}>
    {selection && <div className={styles.batchBar}>
      <span className="tabular-nums">{t('当前结果已选 {0} 条', selection.resultCount)}</span>
      <button type="button" disabled={!all.length} onClick={toggleAll}>
        {checked ? t('取消全选当前结果') : t('全选当前结果')}</button>
    </div>}
    {groups.map(group => {
      const foldedHere = folded.has(group.key)
      const items = foldedHere ? [] : group.items.slice(0, remaining)
      remaining -= items.length
      if (!items.length && !foldedHere) return null
      return <section key={group.key}>
        <div className={styles.group}>
          <button type="button" aria-expanded={!foldedHere} onClick={() => {
            const next = new Set(folded)
            if (foldedHere) next.delete(group.key)
            else next.add(group.key)
            setFolded(next)
          }}>{foldedHere ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            <strong className="truncate text-foreground">{group.label}</strong>{group.items.length}</button>
        </div>
        {items.map(item => {
          const version = versions.get(item.versionId)
          const disabled = !!selection && version?.state === 'released'
          const selectedHere = selection ? selection.ids.has(item.id) : selected === item.id
          return <article key={item.id} id={`requirement-${item.id}`}>
            <div className={styles.row} data-current={selectedHere}>
              {selection && !disabled && <RequirementSelection item={item} selection={selection} />}
              <button type="button" aria-current={!selection && selectedHere} disabled={disabled}
                id={`requirement-link-${item.id}`} aria-label={`${selection ? t('切换选择') : t('审阅')} ${item.key} ${item.title}`}
                onClick={() => selection ? selection.toggle(item.id, !selectedHere) : onRead(item)}
                onKeyDown={event => {
                  if (selection || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
                  event.preventDefault()
                  const next = visible[visible.indexOf(item) + (event.key === 'ArrowUp' ? -1 : 1)]
                  if (!next) return
                  onRead(next)
                  requestAnimationFrame(() => document.getElementById('requirement-link-' + next.id)?.focus())
                }}>
                <PoolTicket item={item} version={version} subIssues={childrenById.get(item.id)} bot={bots.get(item.id)} />
              </button>
              {!selection && <Tip content={t('打开详情')}>
                <button type="button" className={styles.direct} aria-label={item.title}
                  onClick={() => onOpen(item)}><ChevronRight size={14} aria-hidden /></button>
              </Tip>}
            </div>
            {selection && !disabled && childrenById.get(item.id)?.map(child => <div className={styles.child} key={child.id}>
              <RequirementSelection item={child} selection={selection} />
              <span className="shrink-0 whitespace-nowrap font-mono">{child.key}</span><span className="truncate">{child.title}</span>
            </div>)}
          </article>
        })}
      </section>
    })}
    {remaining === 0 && visible.length > Math.max(limit, current + 1) &&
      <Button size="xs" variant="ghost" onClick={() => setLimit(Math.max(limit, current + 1) + 50)}>{t('显示更多需求')}</Button>}
    {!groups.length && <QueueEmpty filters={filters} empty={empty} onClear={onClear} onFilter={onFilter} />}
  </ScrollArea>
}
