import { ScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { localizedDateFormat } from '@/lib/i18n/format'
import { addDays, format, isWeekend, parseISO, startOfISOWeek } from 'date-fns'
import { ArrowUpRight, CalendarMinus, ChevronLeft, ChevronRight, Flag } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import type { Requirement, Version } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { directionOf } from '../dashboard/dashboard-data'
import { Direction, IssueState, Person } from '../dashboard/dashboard-parts'
import { CalendarImport } from '../requirement/calendar-import'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { DirectionDot } from '../shared/direction-badge'
import { PriorityLabel } from '../shared/priority-picker'
import { useAsyncAction } from '../shared/use-async-action'
import styles from './surfaces.module.scss'

const iso = (date: Date) => format(date, 'yyyy-MM-dd')
const weekday = localizedDateFormat({ weekday: 'short' })

export function PoolCalendar({ rows, versions, target, selected, onSelect, onRead }: {
  rows: Requirement[], versions: Map<number, Version>, target: number, selected: number,
  onSelect: (item: Requirement) => void, onRead: (item: Requirement) => void
}) {
  const [week, setWeek] = useState(() => {
    const now = startOfISOWeek(new Date())
    const dates = rows.map(r => r.plannedDate).filter((s): s is string => !!s).sort()
    if (!dates.length || dates.some(d => d >= iso(now) && d <= iso(addDays(now, 13)))) return now
    return startOfISOWeek(parseISO(dates.find(d => d >= iso(now)) ?? dates.at(-1)!))
  })
  const [showWeekend, setWeekend] = useState(false)
  const [dragging, drag] = useState<number>()
  const [over, setOver] = useState('')
  const [limit, setLimit] = useState(50)
  const { run, error, busy } = useAsyncAction()
  const revision = useWorkspace(s => s.data?.planning?.revision)
  const today = iso(new Date())
  const range = Array.from({ length: 14 }, (_, i) => addDays(week, i))
  const releases = [...versions.values()].filter(v => !!v.releaseDate && (target < 0 || v.id === target))
  const byDate = Map.groupBy(rows, r => r.plannedDate || '')
  const flags = Map.groupBy(releases, v => v.releaseDate)
  const weekend = range.some(d => isWeekend(d) && (byDate.has(iso(d)) || flags.has(iso(d))))
  const dates = range.filter(d => showWeekend || weekend || !isWeekend(d))
  const dated = dates.flatMap(d => byDate.get(iso(d)) || [])
  const undated = byDate.get('') || []
  const choices = [...dated, ...undated]
  const active = choices.find(r => r.id === selected) || choices[0]
  const lines = [...new Set(dated.map(directionOf))]
  const canEdit = (r: Requirement) => !r.versionId || versions.get(r.versionId)?.state === 'open'
  function drop(date: string) {
    const r = rows.find(r => r.id === dragging)
    drag(undefined)
    setOver('')
    if (!r || !canEdit(r) || r.plannedDate === date) return
    void run(() => plan({ kind: 'batch', ids: [r.id], plannedDate: date }, revision)).then(ok => { if (ok) onSelect(r) })
  }
  function card(r: Requirement) {
    const version = versions.get(r.versionId)
    return <button type="button" key={r.id} data-planned-date={r.plannedDate || undefined} aria-current={active?.id === r.id}
      draggable={!busy && canEdit(r)} onDragStart={e => { drag(r.id); e.dataTransfer.setData('text/plain', r.key) }}
      data-dragging={dragging === r.id} onDragEnd={() => { drag(undefined); setOver('') }} onClick={() => onSelect(r)}>
      <strong className="truncate" title={r.title}>{r.title}</strong>
      <span><DirectionDot direction={directionOf(r)} className="size-1.5" /><span className="font-mono">{r.key}</span>
        {!r.plannedDate && !r.versionId ? <PriorityLabel priority={r.priority} />
          : <span className="truncate" title={version?.name}>{version?.name.split(' ')[0] || t('待排期')}</span>}
        <span className="ms-auto truncate">{r.assignee || t('未指派')}</span>
      </span>
    </button>
  }
  const month = format(week, t('yyyy 年 M 月'))
  const end = format(dates.at(-1)!, t('yyyy 年 M 月'))
  return <section className={styles.scene} aria-label={t('双周日历')}>
    <header className={styles.head}>
      <h2>{month}{month === end ? '' : ' – ' + end}</h2>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-xs" title={t('上两周')} onClick={() => setWeek(addDays(week, -14))}><ChevronLeft aria-hidden /></Button>
        <Button variant="ghost" size="icon-xs" title={t('下两周')} onClick={() => setWeek(addDays(week, 14))}><ChevronRight aria-hidden /></Button>
        <Button variant="outline" size="xs" onClick={() => setWeek(startOfISOWeek(new Date()))}>{t('今天')}</Button>
      </div>
      <Button variant="ghost" size="xs" title={weekend ? t('周末有排期，已自动显示') : t('切换周末显示')}
        disabled={weekend} onClick={() => setWeekend(!showWeekend)}>{dates.length === 14 ? t('双周 · 含周末') : t('双周 · 工作日')}</Button>
      <span>{t('{0} 项', dated.length)}</span>
      <div className={styles.legend}>
        {lines.length <= 4 && lines.map(name => <Direction key={name} name={name} />)}
        <Flag size={12} aria-hidden />{t('版本计划发布日')}
      </div>
    </header>
    {!dated.length && <div className="flex flex-wrap items-center gap-2 text-muted" role="status">
      {t('本期暂无已定日期的需求。')}{undated.length > 0 && t('选中未定日期的需求后，可在下方设置计划日。')}
    </div>}
    <ErrorLine message={error} />
    <CalendarImport requirements={undated.filter(canEdit)} />
    <ScrollViewport className={styles.calendar}>
      <ScrollViewport orientation="horizontal" className={styles.days} style={{ '--cols': dates.length / 2 } as CSSProperties}>
        {dates.map(d => {
          const day = iso(d)
          const items = byDate.get(day) || []
          return <ScrollViewport key={day} role="region" aria-label={day} data-today={day === today} data-over={over === day}
            onDragOver={e => { if (dragging) { e.preventDefault(); setOver(day) } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver('') }}
            onDrop={e => { e.preventDefault(); drop(day) }}>
            <h3><b>{d.getDate()}</b>{weekday(d)}{day === today && <span>{t('今天')}</span>}
              {flags.get(day)?.map(v => <span key={v.id} title={v.name} data-late={v.health === 'off_track'}>
                <Flag size={12} aria-hidden />{v.name.split(' ')[0]}{v.health === 'off_track' && t(' 延期')}</span>)}
            </h3>
            <div className={styles.events}>{items.map(card)}
              {!items.length && dated.length > 0 && <p className="py-4 text-center text-muted">{t('暂无计划')}</p>}
            </div>
          </ScrollViewport>
        })}
      </ScrollViewport>
      <ScrollViewport role="complementary" className={styles.undated}>
        <h3><CalendarMinus size={14} aria-hidden />{t('未定计划日')} {undated.length}</h3>
        {[false, true].map(assigned => {
          const list = undated.filter(r => !!r.versionId === assigned)
          return list.length ? <div key={String(assigned)} className={styles.events}>
            <h4>{assigned ? t('已入版') : t('待排期')}　{list.length}</h4>{list.slice(0, limit).map(card)}
            {list.length > limit && <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 50)}>{t('显示更多')}</Button>}
          </div> : null
        })}
      </ScrollViewport>
    </ScrollViewport>
    {active && <footer className={styles.inspector}>
      <div className="me-auto min-w-0"><span className="flex items-center gap-2">{active.key}<Direction name={directionOf(active)} /></span>
        <strong className="block truncate" title={active.title}>{active.title}</strong></div>
      <div><span>{t('需求计划日')}</span><RequirementListDate item={active} key={active.id} /></div>
      <div><span>{t('所属版本')}</span><span className="max-w-40 truncate">{versions.get(active.versionId)?.name || t('待排期')}</span></div>
      <div><span>{t('经办人')}</span><Person name={active.assignee} /></div>
      <div><span>{t('优先级')}</span><PriorityLabel priority={active.priority} /></div>
      <div><span>{t('状态')}</span><IssueState item={active} /></div>
      <Button variant="outline" size="xs" onClick={() => onRead(active)}>{t('审阅需求')}<ArrowUpRight aria-hidden /></Button>
    </footer>}
  </section>
}
