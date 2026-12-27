import { addDays, endOfMonth, endOfWeek, format, getISOWeek, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import type { AppLocale } from './i18n'

export type CalendarMode = 'day' | 'week' | 'month'

export const SHORT_WEEKDAYS_SUN_FIRST = {
  'zh-CN': ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  'en-US': ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
} as const
export const MINI_WEEKDAYS_MON_FIRST = {
  'zh-CN': ['一', '二', '三', '四', '五', '六', '日'],
  'en-US': ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
} as const

export function formatCalendarMonth(date: Date, locale: AppLocale) {
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long' })
}

export function isoDatePrefix(value?: string): string {
  const clean = value?.trim() ?? ''
  const match = clean.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

export function validSlotTime(value?: string): string {
  const clean = value?.trim() ?? ''
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(clean) ? clean : ''
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

export function minutesToTime(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 45, Math.round(total)))
  const h = Math.floor(clamped / 60)
  const m = clamped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function defaultEndTime(startHHMM: string, durationMinutes = 60): string {
  const start = timeToMinutes(startHHMM)
  return minutesToTime(Math.min(23 * 60 + 30, start + durationMinutes))
}

export function slotDurationHours(startHHMM?: string, endHHMM?: string): number {
  const start = validSlotTime(startHHMM)
  if (!start) return 0
  const end = validSlotTime(endHHMM) || defaultEndTime(start)
  const diff = timeToMinutes(end) - timeToMinutes(start)
  return diff > 0 ? Math.round((diff / 60) * 10) / 10 : 1
}

export function formatSlotHours(hours: number): string {
  return Number.isInteger(hours) ? `${hours}.0` : String(hours)
}

export function dateToHHMM(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function buildMiniCalendarWeeks(monthKey: string): string[][] {
  const first = startOfMonth(parseISO(monthKey + '-01'))
  const last = endOfMonth(first)
  const gridStart = startOfWeek(first, { weekStartsOn: 1 })
  const gridEnd = endOfWeek(last, { weekStartsOn: 1 })
  const weeks: string[][] = []
  let cursor = gridStart
  while (cursor <= gridEnd) {
    const week: string[] = []
    for (let i = 0; i < 7; i++) {
      week.push(format(cursor, 'yyyy-MM-dd'))
      cursor = addDays(cursor, 1)
    }
    weeks.push(week)
  }
  return weeks
}

export function findNextOpenSlot(
  occupied: Array<{ start: string; end: string }>,
  preferredStartMin = 9 * 60,
  durationMin = 60,
): { startTime: string; endTime: string } {
  const ranges = occupied
    .map(r => ({ start: timeToMinutes(r.start), end: timeToMinutes(r.end) }))
    .filter(r => r.end > r.start)
  for (let start = preferredStartMin; start + durationMin <= 21 * 60; start += 30) {
    const end = start + durationMin
    if (!ranges.some(r => start < r.end && end > r.start)) {
      return { startTime: minutesToTime(start), endTime: minutesToTime(end) }
    }
  }
  return { startTime: '09:00', endTime: '10:00' }
}

export function formatCalendarHeading(
  mode: CalendarMode,
  activeDate: string,
  weekLabel: (week: number) => string,
  locale: AppLocale,
): { primary: string; secondary?: string } {
  const parsed = parseISO(activeDate)
  if (mode === 'day') {
    return {
      primary: parsed.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' }),
      secondary: SHORT_WEEKDAYS_SUN_FIRST[locale][parsed.getDay()],
    }
  }
  if (mode === 'week') {
    const start = startOfWeek(parsed, { weekStartsOn: 1 })
    const end = endOfWeek(parsed, { weekStartsOn: 1 })
    const range = locale === 'zh-CN'
      ? `${format(start, 'M月d日')} – ${format(end, start.getMonth() === end.getMonth() ? 'd日' : 'M月d日')}`
      : new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).formatRange(start, end)
    return { primary: range, secondary: weekLabel(getISOWeek(parsed)) }
  }
  return { primary: formatCalendarMonth(parsed, locale) }
}
