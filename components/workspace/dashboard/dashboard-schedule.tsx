import { ScrollViewport } from '@/components/ui/scroll-area'
import { t, appLocale } from '@/lib/i18n'
import { addMonths, format, parseISO } from 'date-fns'
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, FolderGit2, Maximize2, Minimize2, UserRound } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { VERSION_HEALTHS } from '@/lib/constants'
import { Button } from '@/components/ui/button'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { dateLabel, monthBounds, nearestScheduleMonth, scheduleSpan, type Preview, type Row } from './dashboard-data'
import { Health, IssueColumns, IssueRow, Person, useOwner } from './dashboard-parts'
import styles from './dashboard-schedule.module.scss'

interface Props {
  rows: Row[]
  today: string
  month: string
  selected: number
  expanded: boolean
  toggle?: () => void
  changeMonth: (month: string) => void
  onSelect: (id: number) => void
  preview: (target: Preview) => void
  focusRequest: number
}

type Span = NonNullable<ReturnType<typeof scheduleSpan>>

function Marker({ released }: { released?: boolean }) {
  return released ? <span className={styles.check}><Check size={11} aria-hidden /></span>
    : <span className={styles.diamond} />
}

function ScheduleRow({ row, span, count, selected, onClick, onDoubleClick }: {
  row: Row, span: Span, count: number, selected: boolean, onClick: () => void, onDoubleClick: () => void
}) {
  const { version: v, done, total } = row
  const owner = useOwner(v)
  const at = (day: number) => day / count * 100 + '%'
  const range = v.startDate && v.releaseDate ? v.startDate + t(' 至 ') + v.releaseDate
    : v.releaseDate ? t('发布 ') + v.releaseDate : v.startDate ? t('开始 ') + v.startDate : t('未排期')
  const released = v.state === 'released'
  const health = released ? t('已发布') : VERSION_HEALTHS.find(h => h.id === v.health)?.label ?? t('正常')
  const title = `${v.name} · ${range} · ${health} · ${owner || t('未指派')} · ${done}/${total}`
  return <Tip content={title + t(' · 双击预览')} side="top"><button type="button" className={styles.row} data-version={v.id} aria-pressed={selected}
    aria-label={title} onClick={onClick} onDoubleClick={onDoubleClick}>
    <span className={styles.info}>
      <span className="truncate">{v.name}</span>
      <Health version={v} />
      <span className="font-mono">{v.releaseDate ? dateLabel(v.releaseDate) : '—'}</span>
      <span className="font-mono">{total ? `${done}/${total}` : '—'}</span>
    </span>
    <span className={styles.track} aria-hidden>
      {span.kind === 'unscheduled' ? <span className={styles.noDate}><CalendarDays size={13} />{t('未排期')}</span> : <>
        {(span.end > span.start || span.endVisible) && <span className={styles.range}
          data-bar data-state={released ? 'released' : v.health} data-start={span.startVisible}
          style={{ left: at(span.start), width: at(span.end - span.start) }}>
          {span.end - span.start > 2 && <span data-owner className={styles.owner}>
            <UserRound size={12} /><span className="truncate">{owner || t('未指派')}</span>
          </span>}
          {span.endVisible && (v.releaseDate ? <Marker released={released} /> : <span className={styles.start} />)}
        </span>}
        {span.daysLate > 0 && span.delayEnd > span.end && <>
          <span className={styles.delay} style={{ left: at(span.end), width: at(span.delayEnd - span.end) }} />
          <span className={styles.late} data-end={count - span.delayEnd < 4}
            style={count - span.delayEnd < 4 ? { right: '1%' } : { left: at(span.delayEnd) }}>{t('超出 {0} 天', span.daysLate)}</span>
        </>}
      </>}
    </span>
  </button></Tip>
}

function SelectedVersion({ row, preview }: { row: Row, preview: Props['preview'] }) {
  const { version, pending, projects, total } = row
  const owner = useOwner(version)
  const versionId = version.id
  return <section className={styles.detail} aria-label={t('排期选中版本')}>
    <div>
      <span className="inline-flex gap-2 text-muted"><CalendarDays size={14} />
        {version.startDate && t('{0} 至 ', dateLabel(version.startDate))}{version.releaseDate ? dateLabel(version.releaseDate) : t('未定发布日期')}
      </span>
      <h2><button type="button" className="max-w-full min-w-0" onClick={() => preview({ versionId })}><OverflowTip as="span" className="block max-w-full" text={version.name} /></button></h2>
      <div className="flex items-center gap-3"><span className="text-muted">{t('版本负责人')}</span><Person name={owner} /></div>
      {[...projects].slice(0, 3).map(([id, name]) => <div key={id} className="mt-2 flex items-center gap-2 text-muted">
        <FolderGit2 size={14} /><OverflowTip as="span" text={name} /></div>)}
    </div>
    <div>
      {total > 0 && <IssueColumns row={row} preview={preview} />}
      {!pending.length && <p className="mt-3 text-muted">{total ? t('当前范围没有未完成需求') : t('暂无需求')}</p>}
      {pending.slice(0, 6).map(item => <IssueRow key={item.id} source="schedule" item={item}
        onClick={() => preview({ versionId, issueId: item.id })} />)}
    </div>
  </section>
}

function EmptyMonth({ month, nearby, changeMonth }: Pick<Props, 'month' | 'changeMonth'> & { nearby: string }) {
  const previous = nearby < month
  return <div className={styles.emptyMonth} role="status">
    <span>{t('本月暂无排期')}</span>
    {nearby && <Button size="xs" variant="ghost" onClick={() => changeMonth(nearby)}>
      {previous && <ArrowLeft aria-hidden />}
      {t('查看')} {format(parseISO(nearby + '-01'), t('yyyy 年 M 月'))}
      {!previous && <ArrowRight aria-hidden />}
    </Button>}
  </div>
}

export function DashboardSchedule({ rows, today, month, changeMonth, selected, expanded, toggle, onSelect, preview, focusRequest }: Props) {
  const bounds = monthBounds(month)
  const monthDate = parseISO(bounds.first)
  const days = Array.from({ length: bounds.count }, (_, i) => (monthDate.getDay() + i) % 7)
  const chart = useRef<HTMLDivElement>(null)
  const inMonth = rows.flatMap(row => {
    const span = scheduleSpan(row.version, bounds, today)
    return span ? [{ row, span }] : []
  })
  const firstScheduled = inMonth.find(item => item.span.kind === 'scheduled')
  const focused = (inMonth.find(({ row }) => row.version.id === selected) ?? firstScheduled)?.row
  const todayDay = today.startsWith(month) ? Number(today.slice(-2)) : 0
  const hint = !firstScheduled && <EmptyMonth month={month} changeMonth={changeMonth}
    nearby={nearestScheduleMonth(rows, month, today)} />
  const shift = (amount: number) => changeMonth(format(addMonths(monthDate, amount), 'yyyy-MM'))

  function center(locate: boolean) {
    const el = chart.current
    if (!el || !el.clientWidth) return
    const target = (locate && el.querySelector<HTMLElement>('[aria-pressed=true] [data-bar]'))
      || el.querySelector<HTMLElement>('[aria-current=date]')
    if (!target) { el.scrollLeft = 0; return }
    const frozen = el.querySelector<HTMLElement>('[data-frozen]')?.offsetWidth ?? 0
    const rect = target.getBoundingClientRect()
    el.scrollLeft += rect.right - (target.hasAttribute('data-bar') ? 0 : rect.width / 2)
      - el.getBoundingClientRect().left - (el.clientWidth + frozen) / 2
  }
  useLayoutEffect(() => { center(false) }, [month, todayDay])
  useLayoutEffect(() => { if (focusRequest) center(true) }, [focusRequest])
  useLayoutEffect(() => {
    const el = chart.current
    const frozen = el?.querySelector<HTMLElement>('[data-frozen]')
    if (!el || !frozen) return
    // A cropped name beneath the sticky version column could read as a different owner.
    let visibility: IntersectionObserver | undefined
    const resize = new ResizeObserver(() => {
      visibility?.disconnect()
      visibility = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const clipped = entry.intersectionRect.width < entry.boundingClientRect.width - 1
          entry.target.toggleAttribute('data-clipped', clipped)
        }
      }, { root: el, rootMargin: `0px 0px 0px -${frozen.offsetWidth}px`, threshold: [0, 0.99, 1] })
      el.querySelectorAll('[data-owner]').forEach(owner => visibility?.observe(owner))
    })
    resize.observe(frozen)
    return () => { resize.disconnect(); visibility?.disconnect() }
  }, [month, rows, today])

  return <div className={styles.schedule} data-dense={expanded}>
    <div className={styles.tools}>
      <Button variant="ghost" size="icon-xs" aria-label={t('上个月')} onClick={() => shift(-1)}><ChevronLeft /></Button>
      <strong aria-live="polite">{format(monthDate, t('yyyy 年 M 月'))}</strong>
      <Button variant="ghost" size="icon-xs" aria-label={t('下个月')} onClick={() => shift(1)}><ChevronRight /></Button>
      <Button variant="secondary" size="xs" onClick={() => { changeMonth(today.slice(0, 7)); center(false) }}>{t('今天')}</Button>
      <span className="flex-1" />
      {firstScheduled ? <div className={styles.legend}>
        <Marker />{t('计划发布')}<Marker released />{t('已发布')}<span className={styles.swatch} />{t('延期')}
      </div> : inMonth.length > 0 && hint}
      {toggle && <Button variant="ghost" size="icon-xs" title={expanded ? t('专注排期') : t('显示风险区')} onClick={toggle}>
        {expanded ? <Maximize2 /> : <Minimize2 />}
      </Button>}
    </div>
    <ScrollViewport orientation="horizontal" ref={chart} className={styles.chart} tabIndex={0} role="region" aria-label={t('版本发布排期')}>
      <div className={styles.table} style={{ '--days': days.length } as CSSProperties}>
        <div className={styles.grid} aria-hidden>
          {days.map((day, i) => <span data-day={day} key={i} />)}
          {!!todayDay && <span className={styles.today} style={{ left: (todayDay - .5) / days.length * 100 + '%' }} />}
        </div>
        <div className={styles.row}>
          <div className={styles.info} data-frozen><span>{t('版本')}</span><span>{t('状态')}</span><span>{t('发布日期')}</span><span>{t('需求完成')}</span></div>
          <div className={styles.dates}>{days.map((day, i) => <div key={i} data-day={day} aria-current={todayDay === i + 1 ? 'date' : undefined}>
            {(appLocale === 'zh-CN' ? '日一二三四五六' : 'SMTWTFS')[day]}<span>{i + 1}</span></div>)}</div>
        </div>
        {inMonth.map(({ row, span }) => <ScheduleRow key={row.version.id} row={row} span={span} count={days.length}
          selected={focused === row} onClick={() => onSelect(row.version.id)}
          onDoubleClick={() => preview({ versionId: row.version.id })} />)}
        {hint && <div className={styles.emptySlot} data-has-rows={inMonth.length > 0}>{hint}</div>}
      </div>
    </ScrollViewport>
    {focused && <SelectedVersion row={focused} preview={preview} />}
  </div>
}
