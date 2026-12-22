'use client'

import { t, appLocale } from '@/lib/i18n'
import FullCalendar from '@fullcalendar/react'
import type { CalendarOptions, CalendarRef, DatesSetInfo, EventClickInfo, EventDropInfo, EventReceiveInfo, EventResizeDoneInfo } from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import zhCnLocale from '@fullcalendar/react/locales/zh-cn'
import classicTheme from '@fullcalendar/react/themes/classic'
import '@fullcalendar/react/skeleton.css'
import '@fullcalendar/react/themes/classic/theme.css'
import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns'
import { Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { dateToHHMM, defaultEndTime, findNextOpenSlot, isoDatePrefix, SHORT_WEEKDAYS_SUN_FIRST, validSlotTime, type CalendarMode } from '@/lib/calendar-time'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { Requirement, Version } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { useIsMobile } from '@/lib/use-mobile'
import { useWorkspace } from '@/lib/workspace-store'
import { ErrorLine } from '@/components/ui/form-parts'
import { useAsyncAction } from '../shared/use-async-action'
import { CalendarAgenda } from './calendar-agenda'
import { CalendarEventCard } from './calendar-event-card'
import { CalendarImport } from './calendar-import'
import { CalendarRightDock } from './calendar-right-dock'
import { CalendarToolbar } from './calendar-toolbar'
import { buildCalendarEvents, buildDayDotMap } from './calendar-events'
import styles from './requirement-calendar.module.scss'

type EventContentFn = Extract<NonNullable<CalendarOptions['eventContent']>, (...args: never[]) => unknown>
type EventContentInfo = Parameters<EventContentFn>[0]
type DayCellTopFn = Extract<NonNullable<CalendarOptions['dayCellTopContent']>, (...args: never[]) => unknown>
type DayCellTopInfo = Parameters<DayCellTopFn>[0]
type DayHeaderFn = Extract<NonNullable<CalendarOptions['dayHeaderContent']>, (...args: never[]) => unknown>
type DayHeaderInfo = Parameters<DayHeaderFn>[0]

const VIEW_MAP: Record<CalendarMode, string> = { day: 'timeGridDay', week: 'dayGridWeek', month: 'dayGridMonth' }

interface CalendarProps {
  version?: Version; versions?: Version[]; requirements: Requirement[]; checks: GitChecksByDirectory
  readOnly?: boolean; initialMode?: CalendarMode; onCreate?: (plannedDate?: string) => void; onOpen: (requirement: Requirement) => void
}

export function RequirementCalendar({ version, versions, requirements, checks, readOnly = false, initialMode = 'month', onCreate, onOpen }: CalendarProps) {
  const calendarRef = useRef<CalendarRef>(null)
  const revision = useWorkspace(state => state.data?.planning?.revision)
  const { busy, error, run } = useAsyncAction()
  const unscheduled = useMemo(() => requirements.filter(req => !req.plannedDate), [requirements])
  const mobile = useIsMobile()
  const reqById = useMemo(() => new Map(requirements.map(item => [item.id, item])), [requirements])

  const firstVersion = versions?.[0] ?? version
  const windowStart = isoDatePrefix(version?.startDate)
  const windowEnd = isoDatePrefix(version?.releaseDate)
  const hasVersionWindow = !!(windowStart && windowEnd && windowStart <= windowEnd)
  const todayIso = format(new Date(), 'yyyy-MM-dd')
  const initialDate = isoDatePrefix(firstVersion?.startDate) || isoDatePrefix(firstVersion?.releaseDate)
    || isoDatePrefix(requirements.find(item => item.plannedDate)?.plannedDate) || todayIso

  const [mode, setMode] = useState<CalendarMode>(initialMode)
  const [activeDate, setActiveDate] = useState(initialDate)
  const [focusWindow, setFocusWindow] = useState(hasVersionWindow)
  const [dockOpen, setDockOpen] = useState(true)
  const monthKey = activeDate.slice(0, 7)

  const goToDate = useCallback((isoDate: string, nextMode?: CalendarMode) => {
    const targetMode = nextMode ?? mode
    setActiveDate(isoDate)
    if (nextMode && nextMode !== mode) setMode(nextMode)
    const api = calendarRef.current?.getApi()
    if (!api) return
    if (nextMode && nextMode !== mode) api.changeView(VIEW_MAP[targetMode], isoDate)
    else api.gotoDate(isoDate)
  }, [mode])

  const switchMode = useCallback((next: CalendarMode) => {
    if (next === mode) return
    setMode(next)
    calendarRef.current?.getApi().changeView(VIEW_MAP[next], activeDate)
  }, [mode, activeDate])

  function step(amount: number) {
    if (amount === 0) return goToDate(todayIso)
    const current = parseISO(activeDate)
    const next = mode === 'day' ? addDays(current, amount) : mode === 'week' ? addWeeks(current, amount) : addMonths(current, amount)
    goToDate(format(next, 'yyyy-MM-dd'))
  }

  useEffect(() => {
    if (mobile) return
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement | null)?.isContentEditable) return
      const key = e.key.toLowerCase()
      if (key === 'd') switchMode('day')
      else if (key === 'w') switchMode('week')
      else if (key === 'm') switchMode('month')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobile, switchMode])

  const events = useMemo(() => buildCalendarEvents({ version, versions, requirements, checks, readOnly }), [version, versions, requirements, checks, readOnly, appLocale])
  const dayDots = useMemo(() => buildDayDotMap(requirements, checks), [requirements, checks])
  const dayHasEvents = useMemo(() => requirements.some(req => isoDatePrefix(req.plannedDate) === activeDate), [requirements, activeDate])

  function handleEventClick(arg: EventClickInfo): void {
    const req = reqById.get(Number(arg.event.extendedProps?.reqId))
    if (req) onOpen(req)
  }

  function persistSchedule(reqId: number, start: Date | null, end: Date | null, allDay: boolean, revert: () => void) {
    if (!reqId || !start || readOnly || busy) return revert()
    const plannedDate = format(start, 'yyyy-MM-dd')
    const plannedStartTime = allDay ? '' : dateToHHMM(start)
    const plannedEndTime = allDay ? '' : (end && end > start ? dateToHHMM(end) : defaultEndTime(plannedStartTime))
    void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate, plannedStartTime, plannedEndTime }, revision))
      .then(saved => { if (!saved) revert() })
  }

  function handleQuickSlot(reqId: number, dateIso: string) {
    if (readOnly || busy) return
    const occupied = requirements
      .filter(r => isoDatePrefix(r.plannedDate) === dateIso && validSlotTime(r.plannedStartTime))
      .map(r => {
        const start = validSlotTime(r.plannedStartTime)
        return { start, end: validSlotTime(r.plannedEndTime) || defaultEndTime(start) }
      })
    const { startTime, endTime } = findNextOpenSlot(occupied)
    void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate: dateIso, plannedStartTime: startTime, plannedEndTime: endTime }, revision))
  }

  function handleClearSlot(reqId: number, dateIso: string) {
    if (readOnly || busy) return
    void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate: dateIso, plannedStartTime: '', plannedEndTime: '' }, revision))
  }

  function handleEventDrop(arg: EventDropInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    if (arg.view.type === 'dayGridMonth' || arg.view.type === 'dayGridWeek') {
      const nextDate = arg.event.startStr.slice(0, 10)
      if (!reqId || !nextDate || readOnly || busy) return arg.revert()
      void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate: nextDate }, revision))
        .then(saved => { if (!saved) arg.revert() })
      return
    }
    persistSchedule(reqId, arg.event.start, arg.event.end, arg.event.allDay, arg.revert)
  }

  function handleEventResize(arg: EventResizeDoneInfo): void {
    persistSchedule(Number(arg.event.extendedProps?.reqId), arg.event.start, arg.event.end, arg.event.allDay, arg.revert)
  }

  function handleEventReceive(arg: EventReceiveInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    const start = arg.event.start
    const end = arg.event.end
    const allDay = arg.event.allDay || arg.view.type === 'dayGridMonth' || arg.view.type === 'dayGridWeek'
    arg.event.remove()
    if (!reqId || !start || readOnly || busy) return
    const plannedDate = format(start, 'yyyy-MM-dd')
    const plannedStartTime = allDay ? '' : dateToHHMM(start)
    const plannedEndTime = allDay ? '' : (end && end > start ? dateToHHMM(end) : defaultEndTime(plannedStartTime))
    void run(() => plan({ kind: 'batch', ids: [reqId], plannedDate, plannedStartTime, plannedEndTime }, revision))
  }

  const renderEvent = (arg: EventContentInfo) => (
    <CalendarEventCard
      title={arg.event.title} startStr={arg.event.startStr} allDay={arg.event.allDay}
      viewType={arg.view.type} readOnly={readOnly} props={(arg.event.extendedProps ?? {}) as Record<string, unknown>}
      onQuickSlot={handleQuickSlot} onClearSlot={handleClearSlot}
    />
  )

  const dayCellClassNames = (info: { date: Date }) => {
    if (!hasVersionWindow) return ''
    const iso = format(info.date, 'yyyy-MM-dd')
    return iso >= windowStart && iso <= windowEnd ? `rm-in-window ${styles.inVersionWindow}` : ''
  }

  const toolbarNode = (
    <CalendarToolbar
      mode={mode} activeDate={activeDate} mobile={mobile} hasVersionWindow={hasVersionWindow}
      windowStart={windowStart} windowEnd={windowEnd} focusWindow={focusWindow}
      dockOpen={dockOpen} unscheduledCount={unscheduled.length} onStep={step}
      onModeChange={switchMode} onFocusWindowChange={setFocusWindow} onToggleDock={() => setDockOpen(v => !v)}
    />
  )

  return (
    <div className="rm-enter space-y-2">
      {mobile && toolbarNode}
      {error && <ErrorLine message={error} />}
      {!readOnly && <CalendarImport requirements={requirements} />}
      {mobile ? (
        <CalendarAgenda month={monthKey} readOnly={readOnly} events={events} tasks={reqById} onOpen={onOpen} />
      ) : (
        <div className={styles.calendarFrame}>
          {toolbarNode}
          {mode === 'day' && !dayHasEvents && (
            <div className={styles.emptyDayBanner}>{t('当天暂无排期，可从右侧拖入需求或点击下方时间格新建')}</div>
          )}
          <div className={styles.calendarWorkspace}>
            <div
              className={styles.calendarShell}
              data-mode={mode}
              data-focus-window={mode === 'month' && focusWindow && hasVersionWindow ? 'true' : undefined}
            >
              <FullCalendar
                ref={calendarRef}
                plugins={[classicTheme, dayGridPlugin, timeGridPlugin, interactionPlugin]}
                locale={zhCnLocale}
                initialView={VIEW_MAP[initialMode]}
                initialDate={initialDate}
                headerToolbar={false}
                eventDisplay="block"
                height={mode === 'month' ? 'auto' : '100%'}
                firstDay={1}
                dayHeaders={mode !== 'day'}
                dayMaxEvents={mode === 'month' ? 4 : undefined}
                allDaySlot={true}
                allDayText={t('全天')}
                slotMinTime="08:00:00"
                slotMaxTime="22:00:00"
                slotDuration="00:30:00"
                slotHeaderContent={info => <span className={styles.slotLabel}>{format(info.date, 'HH:mm')}</span>}
                slotEventOverlap={false}
                scrollTime="09:00:00"
                nowIndicator={true}
                editable={!readOnly && !busy}
                droppable={!readOnly && !busy}
                eventDurationEditable={!readOnly && !busy}
                events={events}
                dayCellClass={dayCellClassNames}
                dayHeaderContent={(info: DayHeaderInfo) => {
                  if (mode !== 'week') return info.text
                  const iso = format(info.date, 'yyyy-MM-dd')
                  const isEdge = hasVersionWindow && (iso === windowStart || iso === windowEnd)
                  return (
                    <button
                      type="button" className={styles.weekHeaderBtn} title={t('查看 {0} 日程', iso)}
                      data-today={info.isToday || undefined} data-selected={iso === activeDate || undefined} data-edge={isEdge || undefined}
                      onClick={() => goToDate(iso, 'day')}
                    >
                      <span>{SHORT_WEEKDAYS_SUN_FIRST[info.date.getDay()]}</span>
                      <span className="tabular-nums">{info.date.getDate()}</span>
                    </button>
                  )
                }}
                datesSet={(info: DatesSetInfo) => {
                  const startIso = format(info.view.currentStart, 'yyyy-MM-dd')
                  const endIso = format(info.view.currentEnd, 'yyyy-MM-dd')
                  setActiveDate(prev => (prev >= startIso && prev < endIso ? prev : startIso))
                }}
                eventClick={handleEventClick}
                eventDrop={handleEventDrop}
                eventResize={handleEventResize}
                eventReceive={handleEventReceive}
                eventContent={renderEvent}
                dateClick={info => { if (onCreate && !readOnly && mode !== 'month') onCreate(info.dateStr.slice(0, 10)) }}
                dayCellTopContent={(info: DayCellTopInfo) => {
                  const iso = format(info.date, 'yyyy-MM-dd')
                  if (mode === 'week') {
                    return onCreate && !readOnly ? (
                      <span className={styles.weekTopBar}>
                        <Plus aria-hidden="true" className={styles.dayAddHint} onClick={e => { e.stopPropagation(); onCreate(iso) }} />
                      </span>
                    ) : null
                  }
                  const isEdge = hasVersionWindow && (iso === windowStart || iso === windowEnd)
                  return (
                    <span className={styles.dayHeader}>
                      {onCreate && !readOnly && <Plus aria-hidden="true" className={styles.dayAddHint} onClick={e => { e.stopPropagation(); onCreate(iso) }} />}
                      <button type="button" title={t('查看 {0} 日程', iso)} className={info.isToday ? styles.todayNum : isEdge ? styles.edgeDayNum : styles.dayNumBtn} onClick={e => { e.stopPropagation(); goToDate(iso, 'day') }}>
                        {info.text}
                      </button>
                    </span>
                  )
                }}
              />
            </div>

            {dockOpen && (
              <CalendarRightDock
                mode={mode} activeDate={activeDate} todayIso={todayIso}
                windowStart={windowStart} windowEnd={windowEnd} hasVersionWindow={hasVersionWindow}
                requirements={requirements} unscheduled={unscheduled} dayDots={dayDots} readOnly={readOnly}
                onSelectDate={iso => goToDate(iso, mode === 'month' ? 'day' : undefined)} onOpen={onOpen}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
