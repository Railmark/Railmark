'use client'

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
import { ChevronLeft, ChevronRight, Flag, Plus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement, Version } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph } from '../shared/status'
import { buildCalendarEvents, isoDatePrefix, readScheduleMap, saveScheduleDate } from './calendar-events'
import styles from './requirement-calendar.module.scss'

export function RequirementCalendar({
  version,
  versions,
  requirements,
  checks,
  onCreate,
  onOpen,
}: {
  version?: Version
  versions?: Version[]
  requirements: Requirement[]
  checks: GitChecksByDirectory
  onCreate?: () => void
  onOpen: (requirement: Requirement) => void
}) {
  const calendarRef = useRef<CalendarRef>(null)
  const [scheduleMap, setScheduleMap] = useState<Record<number, string>>(() => readScheduleMap())
  const [viewTitle, setViewTitle] = useState('')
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
    || isoDatePrefix(requirements[0]?.updatedAt)
    || new Date().toISOString().slice(0, 10)

  const events = useMemo(
    () => buildCalendarEvents({ version, versions, requirements, scheduleMap, checks }),
    [version, versions, requirements, scheduleMap, checks],
  )

  function handleEventClick(arg: EventClickInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    const req = reqById.get(reqId)
    if (req) onOpen(req)
  }

  function handleEventDrop(arg: EventDropInfo): void {
    const reqId = Number(arg.event.extendedProps?.reqId)
    const nextDate = arg.event.startStr.slice(0, 10)
    if (!reqId || !nextDate) return
    setScheduleMap(saveScheduleDate(reqId, nextDate))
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
        data-state={String(props.state ?? '')}
        data-priority={String(props.priority ?? '')}
        title={`${props.direction ? `[${String(props.direction)}] ` : ''}${props.key ? `${props.key} ` : ''}${arg.event.title}${props.versionName ? ` · ${String(props.versionName)}` : ''}${props.repoName ? ` · ${String(props.repoName)}` : ''}`}
      >
        <StateGlyph state={String(props.state ?? 'todo')} className="size-3 shrink-0" />
        {props.direction ? <DirectionDot direction={String(props.direction)} className="size-1.5" /> : null}
        {props.key && <span className="shrink-0 font-mono text-[10px] text-muted">{String(props.key)}</span>}
        <span className="min-w-0 flex-1 truncate font-medium">{arg.event.title}</span>
        {props.priority === 'urgent' && props.state !== 'done' ? (
          <span aria-label="紧急" className="size-1.5 shrink-0 rounded-full bg-danger" />
        ) : null}
        {props.hasIssues ? (
          <span aria-label="Git 异常" className="size-1.5 shrink-0 rounded-full bg-danger" />
        ) : null}
      </div>
    )
  }

  return (
    <div className="rm-enter space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div role="group" aria-label="日历翻页"
            className="inline-flex items-center overflow-hidden rounded-full border border-border bg-surface divide-x divide-separator">
            <Button type="button" size="xs" variant="ghost" aria-label="上一月" className="rounded-none px-2"
              onClick={() => calendarRef.current?.getApi().prev()}>
              <ChevronLeft aria-hidden="true" className="size-3.5" />
            </Button>
            <Button type="button" size="xs" variant="ghost" className="rounded-none px-2.5"
              onClick={() => calendarRef.current?.getApi().today()}>
              今天
            </Button>
            <Button type="button" size="xs" variant="ghost" aria-label="下一月" className="rounded-none px-2"
              onClick={() => calendarRef.current?.getApi().next()}>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
          <h3 className="text-sm font-semibold tabular-nums text-foreground">{viewTitle || initialDate.slice(0, 7)}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted" aria-label="日历图例">
          <span className="inline-flex items-center gap-1">
            <Flag aria-hidden="true" className="size-3 text-accent" />
            <span>版本里程碑</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-muted/65" />
            <span>待开始</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-accent" />
            <span>开发中 / 待评审</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-warning" />
            <span>测试中</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="inline-block h-2.5 w-1 rounded-full bg-success" />
            <span>已完成</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-danger" />
            <span>Git 异常</span>
          </span>
        </div>
      </div>

      <div className={styles.calendarShell}>
        <FullCalendar
          ref={calendarRef}
          plugins={[classicTheme, dayGridPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          initialDate={initialDate}
          locale={zhCnLocale}
          headerToolbar={false}
          fixedWeekCount={false}
          height={calHeight}
          dayMaxEventRows={4}
          editable
          events={events}
          datesSet={(info: DatesSetInfo) => setViewTitle(info.view.title)}
          eventClick={handleEventClick}
          eventDrop={handleEventDrop}
          eventContent={renderEvent}
          dateClick={onCreate ? () => onCreate() : undefined}
          dayCellTopContent={(info: DayCellTopInfo) => (
            <span className={styles.dayHeader}>
              {onCreate && <Plus aria-hidden="true" className={styles.dayAddHint} />}
              <span className={info.isToday
                ? 'inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-accent-foreground'
                : 'tabular-nums'}>
                {info.text}
              </span>
            </span>
          )}
        />
      </div>
    </div>
  )
}
