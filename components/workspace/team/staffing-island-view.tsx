'use client'

import { Avatar } from '@heroui/react/avatar'
import { Tip } from '@/components/ui/tip'
import type { Selection, SortDescriptor } from 'react-aria-components'
import { Plus, TriangleAlert } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Version, Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { Button } from '@/components/ui/button'
import { DirectorySearch } from './directory-search'
import {
  SortableColumnHeader,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableContent,
  TableHeader,
  TableRow,
  TableScrollContainer,
} from '@/components/ui/table'
import { EmptyPanel } from '../shared/empty-panel'
import { FloatingInspectorTray, FloatingIslandSplit } from '../shared/floating-island-tray'
import { actorInitials } from './squad-actor-picker'
import { pendingAssignment, scheduledDates, type StaffRow } from './staffing-data'
import { computeActorWorkloads } from './workload-utils'
import styles from './team-island.module.scss'

export function StaffingIslandView({
  data,
  rows,
  actors,
  squads,
  editable,
  namesakes,
  onEdit,
  onImport,
}: {
  data: Workspace
  rows: StaffRow[]
  actors: TeamActor[]
  squads: TeamSquad[]
  editable: boolean
  namesakes: Set<string>
  onEdit: (assignment: Assignment) => void
  onImport: (version: Version) => void
}) {
  const openVersions = useMemo(() => data.versions.filter(v => v.state === 'open'), [data.versions])
  const humans = useMemo(() => actors.filter(a => a.kind === 'human' && a.enabled), [actors])
  const [query, setQuery] = useState('')
  const [squadId, setSquadId] = useState('0')
  const [selectedActorId, setSelectedActorId] = useState<number>(humans[0]?.id ?? 0)
  const [sort, setSort] = useState<SortDescriptor>({ column: 'total', direction: 'descending' })

  const sections = useRef(new Map<number, HTMLDivElement>())
  const label = (m: TeamActor) => namesakes.has(m.displayName) ? `${m.displayName} · #${m.id}` : m.displayName
  function showSegments(actorId: number, versionId: number) {
    setSelectedActorId(actorId)
    requestAnimationFrame(() => {
      const section = sections.current.get(versionId)
      section?.focus({ preventScroll: true })
      section?.scrollIntoView({ block: 'nearest' })
    })
  }

  const cellMap = useMemo(() => {
    const map = new Map<string, StaffRow>()
    for (const r of rows) map.set(`${r.actorId}:${r.versionId}`, r)
    return map
  }, [rows])

  const workloads = useMemo(() => computeActorWorkloads(data), [data])

  const matrixItems = useMemo(() => {
    const kw = query.trim().toLowerCase()
    const sq = squads.find(s => String(s.id) === squadId)
    return humans
      .filter(m => (!sq || sq.actorIds.includes(m.id)) && (!kw || [m.displayName, m.email, '#' + m.id, ...(m.jobs ?? []),
        ...openVersions.flatMap(v => cellMap.get(`${m.id}:${v.id}`)?.assignments.map(a => a.role) ?? [])].join(' ').toLowerCase().includes(kw)))
      .map(member => {
        const wl = workloads.get(member.id)
        let over = Boolean(wl?.overloaded)
        for (const v of openVersions) {
          if (cellMap.get(`${member.id}:${v.id}`)?.issues.length) over = true
        }
        return { member, total: wl?.percent ?? 0, over, breakdown: wl?.breakdown ?? '' }
      })
  }, [humans, squads, squadId, query, openVersions, cellMap, workloads])

  const sorted = useMemo(() => {
    const dir = sort.direction === 'descending' ? -1 : 1
    return [...matrixItems].sort((a, b) => {
      if (sort.column === 'name') return a.member.displayName.localeCompare(b.member.displayName, 'zh-CN') * dir
      if (sort.column === 'total') return (a.total - b.total) * dir
      const colKey = String(sort.column ?? '')
      if (colKey.startsWith('v-')) {
        const vId = Number(colKey.slice(2))
        if (Number.isFinite(vId) && vId > 0) {
          const pa = cellMap.get(`${a.member.id}:${vId}`)?.assignments.reduce((s, x) => s + x.percent, 0) ?? 0
          const pb = cellMap.get(`${b.member.id}:${vId}`)?.assignments.reduce((s, x) => s + x.percent, 0) ?? 0
          return (pa - pb) * dir
        }
      }
      return 0
    })
  }, [matrixItems, sort, cellMap])

  const activeItem = sorted.find(x => x.member.id === selectedActorId) ?? sorted[0]
  const canAdd = editable && openVersions.length > 0

  function onSelectionChange(keys: Selection) {
    if (keys === 'all') return
    const first = [...keys][0]
    if (first !== undefined) {
      const key = String(first)
      const parsed = key.startsWith('m-') ? Number(key.slice(2)) : Number(key)
      if (Number.isFinite(parsed)) setSelectedActorId(parsed)
    }
  }

  const toolbar = (
    <div className={styles.toolbar}>
      <div className={styles.toolbarLeft}>
        <DirectorySearch label={t('搜索人员投入')} placeholder={t('姓名、编号、职责')} clearLabel={t('清空搜索')}
          query={query} onQueryChange={setQuery} onReset={squadId !== '0' ? () => { setQuery(''); setSquadId('0') } : undefined}
          filter={squads.length ? { label: t('按小队筛选投入'), value: squadId, onChange: setSquadId,
            options: [{ label: t('全部小队'), value: '0' }, ...squads.map(s => ({ label: s.name, value: String(s.id) }))] } : undefined} />
      </div>
      {canAdd && (
        <div className={styles.toolbarRight}>
          <Button type="button" size="xs" variant="outline" className="rounded-full"
            onClick={() => openVersions[0] && onImport(openVersions[0])}>{t('从小队带入')}</Button>
          <Button type="button" size="xs" className="rounded-full"
            onClick={() => onEdit({ ...pendingAssignment(openVersions[0].id, activeItem?.member.id ?? 0), ...scheduledDates(openVersions[0]) })}>
            <Plus className="size-3.5" aria-hidden />{t('安排成员投入')}
          </Button>
        </div>
      )}
    </div>
  )

  const table = (
    <Table variant="primary" className="min-h-0 flex-1">
      <TableScrollContainer>
        {!sorted.length ? (
          <div className="p-8">
            <EmptyPanel
              variant="inline"
              className="border-0 bg-transparent shadow-none"
              title={t('没有匹配的安排')}
              body={t('试试其他关键词，或清除筛选条件。')}
              action={(query || squadId !== '0') ? (
                <Button type="button" size="xs" variant="secondary" className="rounded-full"
                  onClick={() => { setQuery(''); setSquadId('0') }}>
                  {t('清除筛选')}
                </Button>
              ) : undefined}
            />
          </div>
        ) : (
        <TableContent
          aria-label={t('成员与版本投入')}
          selectionMode="single"
          selectedKeys={activeItem ? new Set([`m-${activeItem.member.id}`]) : new Set()}
          onSelectionChange={onSelectionChange}
          sortDescriptor={sort}
          onSortChange={setSort}
        >
          <TableHeader>
            <TableColumn id="name" isRowHeader allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('成员')}</SortableColumnHeader>}
            </TableColumn>
            <TableColumn id="total" allowsSorting>
              {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{t('总负荷')}</SortableColumnHeader>}
            </TableColumn>
            {openVersions.map(v => (
              <TableColumn key={`v-${v.id}`} id={`v-${v.id}`} allowsSorting>
                {({ sortDirection }) => <SortableColumnHeader sortDirection={sortDirection}>{v.name}</SortableColumnHeader>}
              </TableColumn>
            ))}
          </TableHeader>
          <TableBody>
            {sorted.map(item => (
              <TableRow key={`m-${item.member.id}`} id={`m-${item.member.id}`}>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar size="sm" variant="soft" color={item.member.userId ? 'accent' : 'default'} className="size-6 shrink-0">
                      <Avatar.Fallback>{actorInitials(item.member.displayName)}</Avatar.Fallback>
                    </Avatar>
                    <span className={styles.cellTitle}>{label(item.member)}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <Tip content={item.breakdown || undefined} disabled={!item.breakdown}><span className={styles.statusPill}
                    data-tone={item.over || item.total > 100 ? 'danger' : item.total > 0 ? 'accent' : undefined}>
                    {item.over && <TriangleAlert className="size-3" aria-hidden />}
                    {item.total}%
                  </span></Tip>
                </TableCell>
                {openVersions.map(v => {
                  const cell = cellMap.get(`${item.member.id}:${v.id}`)
                  const pct = cell?.assignments.reduce((s, a) => s + a.percent, 0) ?? 0
                  const pending = Boolean(cell?.assignments.some(a => !a.percent))
                  const first = cell?.assignments[0]
                  const multiple = (cell?.assignments.length ?? 0) > 1
                  const value = pct > 0 ? `${pct}%` : t('待排时间')
                  return (
                    <TableCell key={v.id}>
                      {first && !editable ? (
                        <span className={styles.allocPill} data-over={!!cell?.issues.length} data-pending={pending}>{value}</span>
                      ) : first ? (
                        <button type="button" className={styles.allocPill}
                          data-over={Boolean(cell?.issues.length) || undefined} data-pending={pending || undefined}
                          onClick={e => { e.stopPropagation(); if (multiple) showSegments(item.member.id, v.id); else onEdit(first) }}>
                          {value}{multiple && <span>· {cell?.assignments.length} {t('段')}</span>}
                        </button>
                      ) : canAdd ? (
                        <button type="button" className={styles.allocPill} onClick={e => {
                          e.stopPropagation(); onEdit({ ...pendingAssignment(v.id, item.member.id), ...scheduledDates(v) })
                        }}>+ {t('安排')}</button>
                      ) : <span className={styles.emptyCell}>—</span>}
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </TableContent>
        )}
      </TableScrollContainer>
    </Table>
  )

  const inspector = activeItem ? (
    <FloatingInspectorTray
      ariaLabel={t('投入检视')}
      flush
      header={
        <div className={styles.inspectorHead}>
          <div className={styles.inspectorTitleGroup}>
            <Avatar size="sm" variant="soft" color={activeItem.member.userId ? 'accent' : 'default'} className="size-6 shrink-0">
              <Avatar.Fallback>{actorInitials(activeItem.member.displayName)}</Avatar.Fallback>
            </Avatar>
            <h2 className={styles.inspectorTitle}>{label(activeItem.member)}</h2>
          </div>
          <Tip content={activeItem.breakdown || undefined} disabled={!activeItem.breakdown}><span className={styles.statusPill}
            data-tone={activeItem.over || activeItem.total > 100 ? 'danger' : 'accent'}>
            {activeItem.total}%
          </span></Tip>
        </div>
      }
    >
      {openVersions.map(v => {
        const cell = cellMap.get(`${activeItem.member.id}:${v.id}`)
        const list = cell?.assignments ?? []
        return (
          <div key={v.id} className={styles.inspectorSection} tabIndex={-1} aria-label={v.name} role="group"
            ref={node => { if (node) sections.current.set(v.id, node); else sections.current.delete(v.id) }}>
            <div className={styles.sectionLabel}>
              <span className="truncate">{v.name}</span>
              {canAdd && (
                <button type="button" className={styles.allocPill}
                  onClick={() => onEdit({ ...pendingAssignment(v.id, activeItem.member.id), ...scheduledDates(v) })}>
                  <Plus className="size-3" aria-hidden />{t('加段')}
                </button>
              )}
            </div>
            {list.length === 0 ? (
              <p className={styles.emptyCell}>{t('尚未安排投入')}</p>
            ) : list.map(a => (
              <button key={a.id} type="button" disabled={!editable} className={styles.memberLoadRow} onClick={() => onEdit(a)}>
                <div className="flex min-w-0 flex-col items-start">
                  <span className="text-xs font-medium text-foreground">{a.role || t('未填职责')}</span>
                  <span className="text-[11px] tabular-nums text-muted">{a.startDate ? `${a.startDate} → ${a.endDate}` : t('待排时间')}</span>
                </div>
                <span className={styles.allocPill} data-pending={!a.percent || undefined}>{a.percent ? `${a.percent}%` : t('待排')}</span>
              </button>
            ))}
          </div>
        )
      })}
    </FloatingInspectorTray>
  ) : null

  return <FloatingIslandSplit toolbar={toolbar} table={table} inspector={inspector} inspectorWidth={356} />
}
