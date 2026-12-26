'use client'

import { CalendarClock, ChevronLeft, Plus, Search, TriangleAlert, Users, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Version, Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { pendingAssignment, scheduledDates, type StaffRow } from './staffing-data'
import { StaffingRow } from './staffing-row'
import { computeActorWorkloads } from './workload-utils'
import styles from './team-island.module.scss'

export function StaffingStudioView({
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
  const [selectedVersionId, setSelectedVersionId] = useState<number>(openVersions[0]?.id ?? 0)
  const [reading, setReading] = useState(false)
  const [query, setQuery] = useState('')
  const [squadId, setSquadId] = useState(0)
  const pane = useListPane('staffing', true)

  const activeVersion = openVersions.find(v => v.id === selectedVersionId)
  const activeSquad = squads.find(s => s.id === squadId)
  const kw = query.trim().toLowerCase()

  const scopedRows = useMemo(() => rows.filter(r => {
    if (selectedVersionId > 0 && r.versionId !== selectedVersionId) return false
    if (selectedVersionId === 0 && r.version && r.version.state !== 'open') return false
    if (activeSquad && !activeSquad.actorIds.includes(r.actorId)) return false
    if (!kw) return true
    return [r.member?.displayName, r.member?.email, r.actorId, ...r.assignments.map(a => a.role)]
      .join(' ').toLowerCase().includes(kw)
  }), [rows, selectedVersionId, activeSquad, kw])

  const workloads = useMemo(() => computeActorWorkloads(data), [data])
  const scopedActorIds = useMemo(() => new Set(scopedRows.filter(r => r.actorId > 0).map(r => r.actorId)), [scopedRows])
  const scheduledPcts = selectedVersionId > 0
    ? scopedRows.flatMap(r => r.assignments.filter(a => a.percent > 0).map(a => a.percent))
    : [...scopedActorIds].map(id => workloads.get(id)?.percent ?? 0).filter(p => p > 0)
  const avgLoad = scheduledPcts.length ? Math.round(scheduledPcts.reduce((s, n) => s + n, 0) / scheduledPcts.length) : 0
  const overloadIssues = scopedRows.flatMap(r => r.issues)
  const canAdd = editable && (activeVersion ? activeVersion.state === 'open' : openVersions.length > 0)

  const versionStats = useMemo(() => {
    const map = new Map<number, { count: number; over: number }>()
    for (const r of rows) {
      const cur = map.get(r.versionId) ?? { count: 0, over: 0 }
      cur.count += 1
      cur.over += r.issues.length
      map.set(r.versionId, cur)
    }
    return map
  }, [rows])

  const listHeader = (
    <div className={styles.searchCapsule} style={{ flex: 1, maxWidth: 'none', minWidth: 0 }}>
      <Search className="size-3.5 shrink-0" aria-hidden />
      <input type="search" aria-label={t('搜索人员投入')} placeholder={t('姓名、编号、职责')}
        value={query} onChange={e => setQuery(e.target.value)} />
      {query && (
        <button type="button" className={styles.clearBtn} aria-label={t('清空搜索')} onClick={() => setQuery('')}>
          <X className="size-3" aria-hidden />
        </button>
      )}
    </div>
  )

  const list = (
    <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
      <div className="space-y-1 pb-4 pl-[var(--workspace-pad-x)] pr-1.5">
        <div className="px-2 pb-1 text-[11px] font-medium text-muted">{t('进行中版本')} ({openVersions.length})</div>
        <button type="button" aria-current={selectedVersionId === 0 ? 'true' : undefined}
          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors"
          style={{ background: selectedVersionId === 0 ? 'var(--accent-soft)' : 'transparent' }}
          onClick={() => { setSelectedVersionId(0); setReading(true) }}>
          <span className="truncate text-[12.5px] font-medium text-foreground">{t('全部进行中版本')}</span>
          <span className="text-[11px] tabular-nums text-muted">{rows.filter(r => !r.version || r.version.state === 'open').length}</span>
        </button>
        {openVersions.map(v => {
          const stat = versionStats.get(v.id) ?? { count: 0, over: 0 }
          const active = selectedVersionId === v.id
          return (
            <button key={v.id} type="button" aria-current={active ? 'true' : undefined}
              className="flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left transition-colors"
              style={{ background: active ? 'var(--accent-soft)' : 'transparent' }}
              onClick={() => { setSelectedVersionId(v.id); setReading(true) }}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12.5px] font-medium text-foreground">{v.name}</span>
                <span className="text-[11px] tabular-nums text-muted">{stat.count}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                <span className="truncate tabular-nums">{v.startDate ? `${v.startDate.slice(5)} → ${v.releaseDate.slice(5)}` : t('未设日期')}</span>
                {stat.over > 0 && <span className="text-danger font-medium">{stat.over} {t('超配')}</span>}
              </div>
            </button>
          )
        })}
      </div>
    </ScrollArea>
  )

  return (
    <ListDetailSplit pane={pane} seamless mobileDetail={reading} listHeader={listHeader} list={list} className="min-h-0 flex-1">
      <div className="flex h-full min-h-0 flex-col bg-[var(--surface-canvas)]">
        <header className={`flex h-11 shrink-0 items-center justify-between gap-2 pr-[var(--workspace-pad-x)] ${pane.collapsed ? 'pl-[var(--workspace-pad-x)]' : 'pl-2'}`}>
          <div className="flex min-w-0 items-center gap-2">
            {!pane.desktop && (
              <Button type="button" size="xs" variant="ghost" className="rounded-full" onClick={() => setReading(false)}>
                <ChevronLeft className="size-3.5" aria-hidden />{t('版本列表')}
              </Button>
            )}
            {pane.collapsed && <SeamlessPaneToggle pane={pane} />}
            <h2 className="truncate text-[14px] font-semibold text-foreground">
              {activeVersion ? activeVersion.name : t('全部进行中版本')}
            </h2>
            {squads.length > 0 && (
              <div className="hidden items-center gap-1 sm:flex">
                <button type="button" className={styles.statusPill} data-tone={squadId === 0 ? 'accent' : undefined}
                  onClick={() => setSquadId(0)}>{t('全部小队')}</button>
                {squads.slice(0, 3).map(sq => (
                  <button key={sq.id} type="button" className={styles.statusPill} data-tone={squadId === sq.id ? 'accent' : undefined}
                    onClick={() => setSquadId(prev => prev === sq.id ? 0 : sq.id)}>{sq.issuePrefix}</button>
                ))}
              </div>
            )}
          </div>
          {canAdd && (
            <Button type="button" size="xs" className="shrink-0 rounded-full"
              onClick={() => onEdit({ ...pendingAssignment(activeVersion?.id ?? openVersions[0]?.id ?? 0, 0), ...scheduledDates(activeVersion) })}>
              <Plus className="size-3.5" aria-hidden /><span>{t('安排成员投入')}</span>
            </Button>
          )}
        </header>

        <div className={`grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden pb-4 pr-[var(--workspace-pad-x)] lg:grid-cols-[minmax(0,1fr)_288px] ${pane.collapsed ? 'pl-[var(--workspace-pad-x)]' : 'pl-2'}`}>
          <ScrollArea className="min-h-0" scrollbarSize="thin" viewportProps={{ size: 0 }}>
            <div className="divide-y divide-separator rounded-[18px] bg-[var(--surface)] pr-1">
              {scopedRows.map(row => (
                <StaffingRow
                  key={`${row.actorId}:${row.versionId}`}
                  versionScoped={Boolean(activeVersion)}
                  showDisambiguator={!!row.member && namesakes.has(row.member.displayName)}
                  data={data}
                  row={row}
                  editable={editable}
                  onEdit={onEdit}
                />
              ))}
              {!scopedRows.length && (
                <p className="p-6 text-center text-xs text-muted">
                  {query || squadId ? t('没有匹配的安排') : t('暂无人员安排')}
                  {!data.versions.length && t('，创建版本后可以排人。')}
                </p>
              )}
            </div>
          </ScrollArea>

          <aside aria-label={t('容量与超配检视')} className="flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-[var(--table-tray-bg)]">
            <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ size: 0 }}>
            <div className={styles.inspectorSection}>
              <div className={styles.sectionLabel}>
                <span className="inline-flex items-center gap-1"><Users className="size-3" aria-hidden />{t('投入概览')}</span>
                <span className="tabular-nums">{scopedRows.length} {t('行')}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-[var(--surface)] px-3 py-2">
                  <div className="text-[11px] text-muted">{t('平均负荷')}</div>
                  <div className="text-base font-semibold tabular-nums text-foreground">{avgLoad}%</div>
                </div>
                <div className="rounded-xl bg-[var(--surface)] px-3 py-2">
                  <div className="text-[11px] text-muted">{t('超配冲突')}</div>
                  <div className="text-base font-semibold tabular-nums" style={{ color: overloadIssues.length ? 'var(--danger-soft-foreground)' : 'var(--foreground)' }}>
                    {overloadIssues.length}
                  </div>
                </div>
              </div>
            </div>

            {activeVersion && (
              <div className={styles.inspectorSection}>
                <div className={styles.sectionLabel}>
                  <span className="inline-flex items-center gap-1"><CalendarClock className="size-3" aria-hidden />{t('版本排期')}</span>
                </div>
                <p className="text-xs tabular-nums text-muted">
                  {activeVersion.startDate || '—'} → {activeVersion.releaseDate || '—'}
                </p>
                {canAdd && (
                  <Button type="button" size="xs" variant="outline" className="w-fit rounded-full" onClick={() => onImport(activeVersion)}>
                    {t('从小队带入')}
                  </Button>
                )}
              </div>
            )}

            <div className={styles.inspectorSection}>
              <div className={styles.sectionLabel}>
                <span className="inline-flex items-center gap-1"><TriangleAlert className="size-3" aria-hidden />{t('超配预警')}</span>
              </div>
              {overloadIssues.length === 0 ? (
                <p className={styles.emptyCell}>{t('当前范围无跨版超配')}</p>
              ) : (
                <div className="space-y-1.5">
                  {overloadIssues.slice(0, 6).map((issue, idx) => (
                    <div key={`${issue.startDate}-${idx}`} className={styles.memberLoadRow}>
                      <span className="truncate text-[11px] tabular-nums text-foreground">{issue.startDate} – {issue.endDate}</span>
                      <span className={styles.statusPill} data-tone="danger">{issue.percent}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.inspectorSection}>
              <div className={styles.sectionLabel}><span>{t('可用成员数')}</span></div>
              <p className="text-xs tabular-nums text-muted">{actors.filter(a => a.kind === 'human' && a.enabled).length} {t('位成员')}</p>
            </div>
            </ScrollArea>
          </aside>
        </div>
      </div>
    </ListDetailSplit>
  )
}
