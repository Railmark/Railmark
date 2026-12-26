import { t } from '@/lib/i18n'
import { ArrowDownWideNarrow, CalendarDays, ChevronDown, ChevronRight, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import type { Requirement, Version } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, Person } from '../dashboard/dashboard-parts'
import { groupRequirements } from '../requirement/requirement-list'
import { RequirementSelection, type Selection } from '../requirement/requirement-selection'
import { PriorityLabel } from '../shared/priority-picker'
import type { VersionFilters } from '../version/version-list-state'
import { useQueuePosition } from './use-queue-position'
import styles from './pool-queue.module.scss'

export function PoolSort({ byDate, onSort }: { byDate: boolean, onSort: (value: boolean) => void }) {
  return <Select aria-label={t('排序')} value={byDate ? 'date' : 'priority'} onValueChange={value => onSort(value === 'date')}>
    <SelectTrigger className={styles.sort}><ArrowDownWideNarrow size={13} aria-hidden />
      <SelectValue>{byDate ? t('计划日') : t('优先级')}</SelectValue>
    </SelectTrigger>
    <SelectContent align="end"><SelectItem value="priority" textValue={t('优先级从高到低')}>{t('优先级从高到低')}</SelectItem>
      <SelectItem value="date" textValue={t('计划日从早到晚')}>{t('计划日从早到晚')}</SelectItem></SelectContent>
  </Select>
}

export function Ticket({ item, version, compact, today }: {
  item: Requirement, version?: Version, compact?: boolean, today?: string
}) {
  const date = item.plannedDate
  const overdue = date && today && date < today && !['done', 'canceled'].includes(item.state)
  return <span className={styles.ticket}>
    <span><span className="font-mono">{item.key}</span><Direction name={directionOf(item)} />
      <span className="ms-auto shrink-0"><PriorityLabel priority={item.priority} /></span></span>
    <strong title={item.title}>{item.title}</strong>
    <span>{!compact && <Person name={item.assignee} />}
      {(version || compact) && <span className="truncate" title={version?.name}>{version?.name.split(' ')[0] || t('待排期')}</span>}
      <span className={compact ? 'shrink-0' : 'ms-auto shrink-0'} data-late={!!overdue}>
        {version?.state === 'released' ? <><LockKeyhole size={12} aria-hidden />{t('已发布')}</>
          : <><CalendarDays aria-hidden size={12} />{date ? date === today ? t('今天') : date.slice(5).replace('-', '/') : t('未定日期')}</>}
      </span>
      {compact && <span className="ms-auto min-w-0"><Person name={item.assignee} /></span>}
    </span>
  </span>
}

export function PoolQueue({ filters, groups, versions, childrenById, selection, onSelectAll, selected, onRead, onOpen,
  byDate, onSort, showSort = true, onClear, empty }: {
  filters: VersionFilters, groups: ReturnType<typeof groupRequirements>, versions: Map<number, Version>, childrenById: Map<number, Requirement[]>,
  selection?: Selection, onSelectAll: (ids: number[]) => void, selected: number, onRead: (item: Requirement) => void,
  onOpen: (item: Requirement) => void, byDate: boolean, onSort: (value: boolean) => void, showSort?: boolean, onClear: () => void, empty: boolean
}) {
  const [limit, setLimit] = useState(50)
  const [folded, setFolded] = useState(new Set<string>())
  const visible = groups.filter(g => !folded.has(g.key)).flatMap(g => g.items)
  const all = groups.flatMap(g => g.items).filter(r => versions.get(r.versionId)?.state !== 'released')
  const current = visible.findIndex(r => r.id === selected)
  let remaining = Math.max(limit, current + 1)
  const { ref, onScroll, onWheel } = useQueuePosition(filters, selected, current)
  const checked = all.length > 0 && all.every(i => selection?.ids.has(i.id))
  const toggleAll = () => {
    const next = new Set(selection?.ids)
    for (const row of all) {
      if (checked) next.delete(row.id)
      else next.add(row.id)
    }
    onSelectAll([...next])
  }
  return <ScrollArea className={styles.queue} onWheel={onWheel} viewportProps={{ ref, onScroll, role: 'region', 'aria-label': t('需求队列'),
    size: 0, className: styles.queueViewport }}>
    {selection && <div className={styles.batchBar}>
      <span className="me-auto">{t('已选择 {0} 条', selection.ids.size)}</span>
      <Button size="xs" variant="ghost" disabled={!all.length} onClick={toggleAll}
        aria-label={checked ? t('取消全选') : t('选择筛选结果中的主需求')}>{checked ? t('取消全选') : t('全选主需求')}</Button>
    </div>}
    {groups.map((group, i) => {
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
          {showSort && !i && !selection && <PoolSort byDate={byDate} onSort={onSort} />}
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
                <Ticket item={item} version={version} />
              </button>
              {!selection && <button type="button" className={styles.direct} aria-label={item.title}
                title={t('打开详情')} onClick={() => { onRead(item); onOpen(item) }}><ChevronRight size={14} aria-hidden /></button>}
            </div>
            {selection && !disabled && childrenById.get(item.id)?.map(child => <div className={styles.child} key={child.id}>
              <RequirementSelection item={child} selection={selection} />
              <span className="font-mono">{child.key}</span><span className="truncate">{child.title}</span>
            </div>)}
          </article>
        })}
      </section>
    })}
    {remaining === 0 && visible.length > Math.max(limit, current + 1) &&
      <Button size="xs" variant="ghost" onClick={() => setLimit(Math.max(limit, current + 1) + 50)}>{t('显示更多需求')}</Button>}
    {!groups.length && <div className={styles.empty}>
      {empty ? t('需求池还是空的') : <><span>{t('没有符合条件的需求')}</span><Button size="xs" variant="outline" onClick={onClear}>{t('清除筛选')}</Button></>}
    </div>}
  </ScrollArea>
}
