'use client'

import { appLocale, t } from '@/lib/i18n'
import { Draggable } from '@fullcalendar/react/interaction'
import { endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { normalizeDirectionName } from '@/lib/business-lines'
import { formatSlotHours, type CalendarMode } from '@/lib/calendar-time'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { MiniCalendar, type MiniCalendarDotTone } from '@/components/ui/mini-calendar'
import { ScrollArea } from '@/components/ui/scroll-area'
import { computeRangeStats } from './calendar-events'
import { CalendarOverflowTooltip, CalendarTipCard } from './calendar-tooltip'
import styles from './calendar-right-dock.module.scss'

export function useCalendarDock(autoCollapse: boolean) {
  const frame = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(true)
  const [manual, setManual] = useState<boolean>()
  useLayoutEffect(() => {
    const host = frame.current
    if (!autoCollapse || !host) return
    const measure = () => {
      // Leave 100px per day beside the 248px dock. Hidden views report zero width.
      if (host.clientWidth) setWide(host.clientWidth >= 960)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    measure()
    return () => observer.disconnect()
  }, [autoCollapse])
  const dockOpen = manual ?? (!autoCollapse || wide)
  return { frame, dockOpen, toggleDock: () => setManual(!dockOpen) }
}

interface CalendarRightDockProps {
  mode: CalendarMode
  activeDate: string
  todayIso: string
  windowStart: string
  windowEnd: string
  hasVersionWindow: boolean
  requirements: Requirement[]
  unscheduled: Requirement[]
  dayDots: ReadonlyMap<string, MiniCalendarDotTone>
  readOnly: boolean
  onSelectDate: (isoDate: string) => void
  onOpen: (requirement: Requirement) => void
}

export function CalendarRightDock({
  mode,
  activeDate,
  todayIso,
  windowStart,
  windowEnd,
  hasVersionWindow,
  requirements,
  unscheduled,
  dayDots,
  readOnly,
  onSelectDate,
  onOpen,
}: CalendarRightDockProps) {
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = listRef.current
    if (!container || readOnly) return
    const draggable = new Draggable(container, {
      itemSelector: '[data-cal-drag-id]',
      eventData(el) {
        return {
          title: el.getAttribute('data-cal-title') ?? '',
          duration: '01:00',
          extendedProps: { reqId: Number(el.getAttribute('data-cal-drag-id') ?? 0) },
        }
      },
    })
    return () => draggable.destroy()
  }, [readOnly, unscheduled.length])

  const statsText = useMemo(() => {
    const parsed = parseISO(activeDate)
    const fmt = (scope: 'day' | 'week' | 'month', start: string, end: string) => {
      const s = computeRangeStats(requirements, start, end)
      const hasHours = s.hours > 0
      const label = scope === 'day' ? t('当日统计') : scope === 'week' ? t('本周统计') : t('本月统计')
      const parts = [t('{0} 项排期', s.count)]
      if (hasHours) parts.push(`${formatSlotHours(s.hours)}h`)
      if (s.urgent > 0) parts.push(t('{0} 紧急', s.urgent))
      return label + (appLocale === 'zh-CN' ? '：' : ': ') + parts.join(' · ')
    }
    if (mode === 'day') return fmt('day', activeDate, activeDate)
    if (mode === 'week') {
      return fmt('week', format(startOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd'), format(endOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd'))
    }
    return fmt('month', format(startOfMonth(parsed), 'yyyy-MM-dd'), format(endOfMonth(parsed), 'yyyy-MM-dd'))
  }, [mode, activeDate, requirements, appLocale])

  return (
    <aside className={styles.dock} aria-label={t('排期栏')}>
      <MiniCalendar
        selectedDate={activeDate}
        todayIso={todayIso}
        rangeStart={hasVersionWindow ? windowStart : ''}
        rangeEnd={hasVersionWindow ? windowEnd : ''}
        dayDots={dayDots}
        prevMonthLabel={t('上一月')}
        nextMonthLabel={t('下一月')}
        onSelectDate={onSelectDate}
      />

      <div className={styles.divider} aria-hidden="true" />

      <div className={styles.queueSection}>
        <div className={styles.queueHeader}>
          <span className={styles.queueTitle}>{t('未定日期')} · {unscheduled.length}</span>
          <span className={styles.queueHint}>{t('拖拽到左侧时间轴或点击打开详情')}</span>
        </div>

        <ScrollArea scrollbarSize="thin" className={styles.queueScroll} viewportProps={{ size: 0 }}>
          <div ref={listRef} className={styles.queueList}>
            {unscheduled.length === 0 ? (
              <p className={styles.emptyQueue}>{t('全部需求均已排期')}</p>
            ) : (
              unscheduled.map(req => {
                const keyLabel = req.key || `#${req.id}`
                const direction = normalizeDirectionName(req.direction)
                const priorityText = req.priority && req.priority !== 'none' ? priorityLabel(req.priority) : ''
                const metaText = [direction, requirementStateLabel(req.state)].filter(Boolean).join(' · ')
                const priorityTone = req.priority === 'urgent' ? 'danger' : req.priority === 'high' ? 'warning' : undefined
                return (
                  <CalendarOverflowTooltip
                    key={req.id}
                    placement="left"
                    watchKey={`${keyLabel}|${req.title}|${metaText}`}
                    content={
                      <CalendarTipCard
                        eyebrow={keyLabel}
                        badge={priorityText}
                        badgeTone={priorityTone}
                        title={req.title}
                        meta={metaText}
                      />
                    }
                  >
                    <button
                      type="button"
                      data-cal-drag-id={req.id}
                      data-cal-title={req.title}
                      className={styles.queueCard}
                      onClick={() => onOpen(req)}
                    >
                      <div className={styles.cardTop}>
                        <span data-ellipsis className={styles.cardKey}>{keyLabel}</span>
                        {priorityText && (
                          <span className={styles.cardPriority} data-priority={req.priority}>
                            {priorityText}
                          </span>
                        )}
                      </div>
                      <p data-ellipsis className={styles.cardTitle}>{req.title}</p>
                      <p data-ellipsis className={styles.cardMeta}>{metaText}</p>
                    </button>
                  </CalendarOverflowTooltip>
                )
              })
            )}
          </div>
        </ScrollArea>
      </div>

      <CalendarOverflowTooltip placement="top" compact watchKey={statsText} content={statsText}>
        <div data-ellipsis className={styles.statsBar}>{statsText}</div>
      </CalendarOverflowTooltip>
    </aside>
  )
}
