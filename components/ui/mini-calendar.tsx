'use client'

import { addMonths, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { buildMiniCalendarWeeks, formatCalendarMonth, MINI_WEEKDAYS_MON_FIRST } from '@/lib/calendar-time'
import { appLocale } from '@/lib/i18n'
import styles from './mini-calendar.module.scss'

export type MiniCalendarDotTone = 'danger' | 'warning' | 'accent' | 'success' | 'muted'

export interface MiniCalendarProps {
  selectedDate: string
  todayIso: string
  rangeStart?: string
  rangeEnd?: string
  dayDots?: ReadonlyMap<string, MiniCalendarDotTone>
  prevMonthLabel: string
  nextMonthLabel: string
  onSelectDate: (isoDate: string) => void
}

export function MiniCalendar({
  selectedDate,
  todayIso,
  rangeStart = '',
  rangeEnd = '',
  dayDots,
  prevMonthLabel,
  nextMonthLabel,
  onSelectDate,
}: MiniCalendarProps) {
  const [monthKey, setMonthKey] = useState(() => selectedDate.slice(0, 7))
  const hasRange = !!(rangeStart && rangeEnd && rangeStart <= rangeEnd)

  useEffect(() => {
    setMonthKey(selectedDate.slice(0, 7))
  }, [selectedDate])

  const weeks = useMemo(() => buildMiniCalendarWeeks(monthKey), [monthKey])
  const visibleWeeks = useMemo(() => {
    if (!hasRange) return weeks
    const hasRangeInMonth = weeks.some(week => week.some(d => d >= rangeStart && d <= rangeEnd))
    if (!hasRangeInMonth) return weeks
    const trimmed = weeks.filter(week => week.some(d => (d >= rangeStart && d <= rangeEnd) || d === selectedDate || d === todayIso || dayDots?.has(d)))
    return trimmed.length > 0 ? trimmed : weeks
  }, [weeks, hasRange, rangeStart, rangeEnd, selectedDate, todayIso, dayDots])

  const monthHeading = formatCalendarMonth(parseISO(monthKey + '-01'), appLocale)

  return (
    <div className={styles.miniCalendar}>
      <div className={styles.miniHeader}>
        <span className={styles.miniTitle}>{monthHeading}</span>
        <div className={styles.miniNav}>
          <button
            type="button"
            className={styles.miniNavBtn}
            aria-label={prevMonthLabel}
            onClick={() => setMonthKey(format(addMonths(parseISO(monthKey + '-01'), -1), 'yyyy-MM'))}
          >
            <ChevronLeft aria-hidden="true" className="size-3.5" />
          </button>
          <button
            type="button"
            className={styles.miniNavBtn}
            aria-label={nextMonthLabel}
            onClick={() => setMonthKey(format(addMonths(parseISO(monthKey + '-01'), 1), 'yyyy-MM'))}
          >
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </div>

      <div className={styles.weekdays} aria-hidden="true">
        {MINI_WEEKDAYS_MON_FIRST[appLocale].map(label => (
          <span key={label} className={styles.weekday}>{label}</span>
        ))}
      </div>

      <div className={styles.weeks}>
        {visibleWeeks.map(week => (
          <div key={week[0]} className={styles.weekRow}>
            {week.map((iso, idx) => {
              const inMonth = iso.startsWith(monthKey)
              const inRange = hasRange && iso >= rangeStart && iso <= rangeEnd
              const bandStart = inRange && (idx === 0 || iso === rangeStart)
              const bandEnd = inRange && (idx === 6 || iso === rangeEnd)
              const isSelected = iso === selectedDate
              const isToday = iso === todayIso
              const isEdge = hasRange && (iso === rangeStart || iso === rangeEnd)
              const dot = dayDots?.get(iso)

              return (
                <button
                  key={iso}
                  type="button"
                  className={styles.dayCell}
                  data-in-window={inRange || undefined}
                  data-band-start={bandStart || undefined}
                  data-band-end={bandEnd || undefined}
                  data-outside={!inMonth || undefined}
                  data-selected={isSelected || undefined}
                  data-today={isToday || undefined}
                  data-edge={isEdge || undefined}
                  aria-label={iso}
                  aria-pressed={isSelected}
                  onClick={() => onSelectDate(iso)}
                >
                  <span className={styles.dayNum}>{Number(iso.slice(8, 10))}</span>
                  {dot && <span className={styles.dayDot} data-tone={dot} aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
