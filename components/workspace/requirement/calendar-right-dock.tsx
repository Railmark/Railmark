'use client'

import { t } from '@/lib/i18n'
import { Draggable } from '@fullcalendar/react/interaction'
import { endOfMonth, endOfWeek, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { useEffect, useMemo, useRef } from 'react'
import { normalizeDirectionName } from '@/lib/business-lines'
import { formatSlotHours, type CalendarMode } from '@/lib/calendar-time'
import { priorityLabel, requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { MiniCalendar, type MiniCalendarDotTone } from '@/components/ui/mini-calendar'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { computeRangeStats } from './calendar-events'
import { CalendarOverflowTooltip, CalendarTipCard } from './calendar-tooltip'
import styles from './calendar-right-dock.module.scss'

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
    if (mode === 'day') {
      const s = computeRangeStats(requirements, activeDate, activeDate)
      return s.urgent > 0
        ? t('当日统计：{0} 项排期 · {1}h · {2} 紧急', s.count, formatSlotHours(s.hours), s.urgent)
        : t('当日统计：{0} 项排期 · {1}h', s.count, formatSlotHours(s.hours))
    }
    if (mode === 'week') {
      const start = format(startOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd')
      const end = format(endOfWeek(parsed, { weekStartsOn: 1 }), 'yyyy-MM-dd')
      const s = computeRangeStats(requirements, start, end)
      return s.urgent > 0
        ? t('本周统计：{0} 项排期 · {1}h · {2} 紧急', s.count, formatSlotHours(s.hours), s.urgent)
        : t('本周统计：{0} 项排期 · {1}h', s.count, formatSlotHours(s.hours))
    }
    const start = format(startOfMonth(parsed), 'yyyy-MM-dd')
    const end = format(endOfMonth(parsed), 'yyyy-MM-dd')
    const s = computeRangeStats(requirements, start, end)
    return s.urgent > 0
      ? t('本月统计：{0} 项排期 · {1}h · {2} 紧急', s.count, formatSlotHours(s.hours), s.urgent)
      : t('本月统计：{0} 项排期 · {1}h', s.count, formatSlotHours(s.hours))
  }, [mode, activeDate, requirements])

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

        <ScrollViewport className={styles.queueScroll}>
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
        </ScrollViewport>
      </div>

      <CalendarOverflowTooltip placement="top" compact watchKey={statsText} content={statsText}>
        <div data-ellipsis className={styles.statsBar}>{statsText}</div>
      </CalendarOverflowTooltip>
    </aside>
  )
}
