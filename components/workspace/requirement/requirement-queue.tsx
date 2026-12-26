'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { ArrowUpDown, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ListFilter } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { matchesQuery } from '@/lib/workspace-data'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DirectionDot } from '../shared/direction-badge'
import { PriorityGlyph } from '../shared/priority-picker'
import { StateGlyph } from '../shared/status'
import styles from './requirement-detail.module.scss'

const pageSize = 50
const order = ['in_progress', 'in_review', 'testing', 'todo', 'backlog', 'done', 'canceled']

export function useDetailQueue(requirements: Requirement[], current: Requirement, teamId: number) {
  const [query, updateQuery] = useState<string>()
  const [reverse, updateReverse] = useState(false)
  const [page, setPage] = useState<number>()
  const [collapsed, setCollapsed] = useState<string[]>([])
  const { versionId, parentId } = current
  function setQuery(value?: string) {
    updateQuery(value)
    setPage(undefined)
    setCollapsed([])
  }
  function setReverse(value: boolean) {
    updateReverse(value)
    setPage(undefined)
  }
  useLayoutEffect(() => {
    setQuery(undefined)
    setReverse(false)
  }, [teamId, versionId, parentId])
  const siblings = useMemo(() => requirements.filter(r =>
    r.versionId === versionId && r.parentId === parentId), [requirements, versionId, parentId])
  const groups = useMemo(() => {
    const byState = new Map<string, Requirement[]>()
    for (const item of siblings) {
      if (query && !matchesQuery(query, item.key, item.title, item.assignee, item.direction)) continue
      const group = byState.get(item.state) ?? []
      group.push(item)
      byState.set(item.state, group)
    }
    return [...byState].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([state, items]) => ({ state, items: reverse ? items.reverse() : items }))
  }, [siblings, query, reverse])
  const items = useMemo(() => groups.flatMap(group => group.items), [groups])
  const index = items.findIndex(item => item.id === current.id)
  const pages = Math.ceil(items.length / pageSize)
  const selectedPage = Math.floor(Math.max(0, index) / pageSize)
  const currentPage = Math.max(0, Math.min(page ?? selectedPage, pages - 1))
  const first = currentPage * pageSize
  let offset = 0
  const visible = groups.map(group => {
    const start = first - offset
    offset += group.items.length
    return { ...group, count: group.items.length, items: group.items.slice(Math.max(0, start), Math.max(0, start + pageSize)) }
  }).filter(group => group.items.length)
  useLayoutEffect(() => {
    setPage(undefined)
    setCollapsed(currentGroups => currentGroups.filter(s => s !== current.state))
  }, [current.id, current.state])
  return {
    current, groups: visible, items, index, pages, page: currentPage, setPage,
    available: siblings.length > 1, query, setQuery, reverse, setReverse, collapsed, setCollapsed,
  }
}

type Queue = ReturnType<typeof useDetailQueue>
type Open = (item: Requirement) => void

export function RequirementQueue({ queue, onOpen }: { queue: Queue, onOpen: Open }) {
  const { current, groups, items, query, setQuery, reverse, setReverse, collapsed, setCollapsed } = queue
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = list.current
    if (node) node.scrollTop = 0
    const selected = node?.querySelector<HTMLElement>('[aria-current=page]')
    if (!node || !selected) return
    const top = selected.getBoundingClientRect().top - node.getBoundingClientRect().top
    if (top < 0 || top + selected.offsetHeight > node.clientHeight) {
      node.scrollTop += top - (node.clientHeight - selected.offsetHeight) / 2
    }
  }, [current.id, queue.page, reverse])
  return (
    <nav aria-label={t('需求队列')} className={styles.queue}>
      <div className="flex items-center gap-1 px-2">
        <h2 className="me-auto text-sm font-semibold">
          {current.parentId ? t('同级子任务') : current.versionId ? t('版本需求') : t('待排期需求')}
          <span className="ms-2 font-normal text-muted">{items.length}</span>
        </h2>
        <Button type="button" variant="ghost" size="icon-xs" data-queue-filter aria-label={t('筛选需求队列')} aria-expanded={query !== undefined}
          onClick={() => setQuery(query === undefined ? '' : undefined)}><ListFilter /></Button>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('组内倒序')} aria-pressed={reverse}
          onClick={() => setReverse(!reverse)}><ArrowUpDown /></Button>
      </div>
      {query !== undefined && <Input type="search" autoFocus fullWidth aria-label={t('搜索队列')} placeholder={t('标题、编号、负责人或业务线')}
        className="mt-2" value={query} onChange={e => setQuery(e.target.value)} />}
      <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ ref: list, size: 0, className: styles.queueList }}>
        {!items.length && <p role="status" className="p-3 text-sm text-muted">{t('没有匹配的需求')}</p>}
        {groups.map(({ state, count, items: group }) => {
          const closed = collapsed.includes(state)
          return (
            <div key={state} className="mb-3">
              <Button type="button" variant="ghost" size="sm" aria-expanded={!closed}
                className="w-full justify-start text-xs font-normal text-muted"
                onClick={() => setCollapsed(closed ? collapsed.filter(s => s !== state) : [...collapsed, state])}>
                <StateGlyph state={state} />{requirementStateLabel(state)} {count}
                <ChevronDown className={closed ? 'ms-auto -rotate-90' : 'ms-auto'} />
              </Button>
              {!closed && group.map(item => (
                <Button type="button" key={item.id} variant="ghost" aria-current={item.id === current.id ? 'page' : undefined}
                  className={styles.queueItem} onClick={() => onOpen(item)}>
                  <span className="flex items-center gap-1.5">
                    <PriorityGlyph priority={item.priority} />{item.key}
                    <span className="ms-auto flex items-center gap-1 tabular-nums">
                      {item.plannedDate ? <><CalendarDays aria-hidden="true" className="size-3" />{item.plannedDate.slice(5)}</> : t('未定日期')}
                    </span>
                  </span>
                  <span className="line-clamp-2 text-sm font-medium whitespace-normal text-foreground wrap-anywhere">{item.title}</span>
                  <span className="flex min-w-0 items-center gap-1.5">
                    <DirectionDot direction={item.direction} />
                    <span className="truncate">{item.direction || t('未归属')}</span>
                    <span className="ms-auto max-w-[55%] truncate">{item.assignee || t('未分配')}{item.assigneeActorId ? ' #' + item.assigneeActorId : ''}</span>
                  </span>
                </Button>
              ))}
            </div>
          )
        })}
      </ScrollArea>
      {queue.pages > 1 && <div className="flex items-center justify-between gap-2 border-t border-separator pt-2 text-xs text-muted">
        <Button size="icon-sm" variant="ghost" aria-label={t('上一页需求')} disabled={!queue.page}
          onClick={() => queue.setPage(queue.page - 1)}><ChevronLeft /></Button>
        {t('第 {0} / {1} 页', queue.page + 1, queue.pages)}
        <Button size="icon-sm" variant="ghost" aria-label={t('下一页需求')} disabled={queue.page + 1 >= queue.pages}
          onClick={() => queue.setPage(queue.page + 1)}><ChevronRight /></Button>
      </div>}
    </nav>
  )
}

export function DetailNavigation({ queue, onOpen }: {
  queue: Queue
  onOpen: Open
}) {
  const { items, index, available } = queue
  if (!available || index < 0) return null
  return (
    <nav aria-label={t('切换需求')} className="ms-auto flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs text-muted">
      <span className="tabular-nums">{index + 1} / {items.length}</span>
      <Button variant="ghost" size="icon-xs" aria-label={t('上一条需求')} disabled={index === 0}
        onClick={() => onOpen(items[index - 1])}><ChevronLeft /></Button>
      <Button variant="ghost" size="icon-xs" aria-label={t('下一条需求')} disabled={index === items.length - 1}
        onClick={() => onOpen(items[index + 1])}><ChevronRight /></Button>
    </nav>
  )
}
