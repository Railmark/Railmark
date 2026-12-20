'use client'

import { t, appLocale } from '../../../lib/i18n'
import FullCalendar from '@fullcalendar/react'
import type {
  CalendarOptions,
  CalendarRef,
  DatesSetInfo,
  EventClickInfo,
  EventDropInfo,
} from '@fullcalendar/react'

type EventContentFn = Extract<NonNullable<CalendarOptions['eventContent']>, (...args: never[]) => unknown>
type EventContentInfo = Parameters<EventContentFn>[0]
type DayCellTopFn = Extract<NonNullable<CalendarOptions['dayCellTopContent']>, (...args: never[]) => unknown>
type DayCellTopInfo = Parameters<DayCellTopFn>[0]
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import zhCnLocale from '@fullcalendar/react/locales/zh-cn'
import classicTheme from '@fullcalendar/react/themes/classic'
import '@fullcalendar/react/skeleton.css'
import '@fullcalendar/react/themes/classic/theme.css'
import { addMonths, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Flag, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement, Version } from '../../../lib/mygo'
import { plan } from '../../../lib/planning/actions'
import { useIsMobile } from '../../../lib/use-mobile'
import { useWorkspace } from '../../../lib/workspace-store'
import { ErrorLine } from '../../ui/form-parts'
import { useAsyncAction } from '../shared/use-async-action'
import { Button } from '../../ui/button'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph } from '../shared/status'
import { CalendarAgenda } from './calendar-agenda'
import { CalendarImport } from './calendar-import'
import { buildCalendarEvents, isoDatePrefix } from './calendar-events'
import styles from './requirement-calendar.module.scss'

export function RequirementCalendar({
  version,
  versions,
  requirements,
  checks,
  readOnly = false,
  onCreate,
  onOpen,
}: {
  version?: Version
  versions?: Version[]
  requirements: Requirement[]
  checks: GitChecksByDirectory
  readOnly?: boolean
  onCreate?: (plannedDate?: string) => void
  onOpen: (requirement: Requirement) => void
}) {
  const calendarRef = useRef<CalendarRef>(null)
  const revision = useWorkspace(state => state.data?.planning?.revision)
  const { busy, error, run } = useAsyncAction()
  const [showAll, setShowAll] = useState(false)
  const unscheduled = requirements.filter(req => !req.plannedDate)
  const mobile = useIsMobile()
  const [calHeight, setCalHeight] = useState(560)
  const reqById = useMemo(() => new Map(requirements.map(item => [item.id, item])), [requirements])

  useEffect(() => {
    const updateHeight = () => setCalHeight(Math.max(560, Math.min(880, window.innerHeight - 215)))
    updateHeight()
    window.addEventListener('resize', updateHeight)
    return () => window.removeEventListener('resize', updateHeight)
  }, [])

  const firstVersion = versions?.[0] ?? version
  const initialDate = isoDatePrefix(firstVersion?.releaseDate)
    || isoDatePrefix(firstVersion?.startDate)
    || isoDatePrefix(requirements.find(item => item.plannedDate)?.plannedDate)
    || format(new Date(), 'yyyy-MM-dd')
  const [month, setMonth] = useState(initialDate.slice(0, 7))
  const monthDate = parseISO(month + '-01')
  function step(amount: number) {
    const target = amount ? addMonths(monthDate, amount) : new Date()
    setMonth(format(target, 'yyyy-MM'))
    calendarRef.current?.getApi().gotoDate(target)
  }

  const events = useMemo(
    () => buildCalendarEvents({ version, versions, requirements, checks, readOnly }),
    [version, versions, requirements, checks, readOnly],
  )

  function handleEventClick(arg: EventClickInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    const req = reqById.get(reqId)
    if (req) onOpen(req)
  }

  function handleEventDrop(arg: EventDropInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    const nextDate = arg.event.startStr.slice(0, 10)
    if (!reqId || !nextDate || readOnly || busy) return arg.revert()
    void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate: nextDate }, revision))
      .then(saved => { if (!saved) arg.revert() })
  }

  function renderEvent(arg: EventContentInfo) {
    const props = arg.event.extendedProps ?? {}
    if (props.milestone) {
      return (
        <div className={styles.eventPill} data-milestone="true" title={arg.event.title}>
          <Flag aria-hidden="true" className="size-2.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate font-medium">{arg.event.title}</span>
        </div>
      )
    }
    return (
      <div
        className={styles.eventPill}
        data-planned-date={arg.event.startStr.slice(0, 10)}
        data-state={String(props.state ?? '')}
        data-priority={String(props.priority ?? '')}
        title={`${props.direction ? `[${String(props.direction)}] ` : ''}${props.key ? `${props.key} ` : ''}${arg.event.title}${props.versionName ? ` · ${String(props.versionName)}` : ''}${props.repoName ? ` · ${String(props.repoName)}` : ''}`}
      >
        <StateGlyph state={String(props.state ?? 'todo')} className="size-3 shrink-0" />
        {props.direction ? <DirectionDot direction={String(props.direction)} className="size-1.5" /> : null}
        {props.key && <span className="shrink-0 font-mono text-[10px] text-muted">{String(props.key)}</span>}
        <span className="min-w-0 flex-1 truncate font-medium">{arg.event.title}</span>
        {props.priority === 'urgent' && props.state !== 'done' ? (
          <span aria-label={t('紧急')} className="size-1.5 shrink-0 rounded-full bg-danger" />
        ) : null}
        {props.hasIssues ? (
          <span aria-label={t('Git 异常')} className="size-1.5 shrink-0 rounded-full bg-danger" />
        ) : null}
      </div>
    )
  }

  return (
    <div className="rm-enter space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div role="group" aria-label={t('日历翻页')}
            className="inline-flex items-center overflow-hidden rounded-full border border-border bg-surface divide-x divide-separator">
            <Button type="button" size="xs" variant="ghost" aria-label={t('上一月')} className="rounded-none px-2"
              onClick={() => step(-1)}>
              <ChevronLeft aria-hidden="true" className="size-3.5" />
            </Button>
            <Button type="button" size="xs" variant="ghost" className="rounded-none px-2.5"
              onClick={() => step(0)}>
              {t('今天')}
            </Button>
            <Button type="button" size="xs" variant="ghost" aria-label={t('下一月')} className="rounded-none px-2"
              onClick={() => step(1)}>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
          <h3 className="text-sm font-semibold tabular-nums text-foreground">{format(monthDate, t('yyyy年M月'))}</h3>
        </div>
        <div className="hidden flex-wrap items-center gap-2.5 text-xs text-muted md:flex" aria-label={t('日历图例')}>
          <span className="inline-flex items-center gap-1">
            <Flag aria-hidden="true" className="size-3 text-accent" />
            <span>{t('版本里程碑')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-muted/65" />
            <span>{t('待开始')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-accent" />
            <span>{t('开发中 / 待评审')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-warning" />
            <span>{t('测试中')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-success" />
            <span>{t('已完成')}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-danger" />
            <span>{t('Git 异常')}</span>
          </span>
        </div>
      </div>

      <ErrorLine message={error} />
      {!readOnly && <CalendarImport requirements={unscheduled.filter(item =>
        !item.versionId || (versions?.find(v => v.id === item.versionId) ?? version)?.state === 'open')} />}
      {unscheduled.length > 0 && (
        <section aria-label={t('未定日期')} className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface px-3 py-1.5">
          <h4 className="me-2 text-xs font-medium text-muted">{t('未定日期 ·')} {unscheduled.length}</h4>
          {(showAll ? unscheduled : unscheduled.slice(0, 8)).map(req => (
            <Button key={req.id} type="button" size="xs" variant="ghost" className="max-w-full" onClick={() => onOpen(req)}>
              <StateGlyph state={req.state} />
              <span className="truncate">{req.title}</span>
            </Button>
          ))}
          {unscheduled.length > 8 && (
            <Button type="button" size="xs" variant="outline" onClick={() => setShowAll(!showAll)}>
              {showAll ? t('收起') : t('另有 {0} 条', unscheduled.length - 8)}
            </Button>
          )}
        </section>
      )}
      {mobile ? <CalendarAgenda month={month} events={events} tasks={reqById} onOpen={onOpen} readOnly={readOnly} /> :
        <div className={styles.calendarShell} aria-busy={busy}>
          <FullCalendar
            ref={calendarRef}
            plugins={[classicTheme, dayGridPlugin, interactionPlugin]}
            initialView="dayGridMonth"
            initialDate={monthDate}
            locale={appLocale === 'zh-CN' ? zhCnLocale : 'en'}
            headerToolbar={false}
            fixedWeekCount={false}
            height={calHeight}
            dayMaxEventRows={4}
            editable={!readOnly && !busy}
            events={events}
            datesSet={(info: DatesSetInfo) => setMonth(format(info.view.currentStart, 'yyyy-MM'))}
            eventClick={handleEventClick}
            eventDrop={handleEventDrop}
            eventContent={renderEvent}
            dateClick={onCreate && !readOnly ? arg => onCreate(arg.dateStr) : undefined}
            dayCellTopContent={(info: DayCellTopInfo) => (
              <span className={styles.dayHeader}>
                {onCreate && !readOnly && <Plus aria-hidden="true" className={styles.dayAddHint} />}
                <span className={info.isToday
                  ? 'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-accent-foreground'
                  : 'tabular-nums'}>
                  {info.text}
                </span>
              </span>
            )}
          />
        </div>}
    </div>
  )
}
