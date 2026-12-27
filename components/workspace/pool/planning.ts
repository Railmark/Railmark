import { t } from '@/lib/i18n'
import { format, differenceInCalendarDays, parseISO } from 'date-fns'
import type { Requirement, Version } from '@/lib/mygo'
import type { Command, PlannedSlot } from '@/lib/planning/types'
import { outside } from '@/lib/planning/workspace'

export type Batch = Extract<Command, { kind: 'batch' }>
export type Method = Batch['dates']

// A changed child date must still be submitted through its parent for a tree move.
export function changedBatchIds(ids: number[], rows: { req: Requirement, changed: boolean }[], movesTree: boolean) {
  const affected = new Set(rows.filter(d => d.changed).map(({ req }) => movesTree ? req.parentId || req.id : req.id))
  return ids.filter(id => affected.has(id))
}

export function resolveDate(date: string, version: Version | undefined, method: Method) {
  if (!version || !outside(date, version)) return date
  if (method === 'clear') return ''
  if (method === 'clamp') return date < version.startDate ? version.startDate : version.releaseDate
  return date
}

export function plannedSlot(req: Requirement, plannedDate = req.plannedDate ?? ''): PlannedSlot {
  return {
    plannedDate,
    plannedStartTime: plannedDate ? req.plannedStartTime || '' : '',
    plannedEndTime: plannedDate ? req.plannedEndTime || '' : '',
  }
}

export function scheduleChanges(rows: Requirement[], target: Version | undefined, method: Method, includeCompleted: boolean) {
  const scheduleById: Record<number, PlannedSlot> = {}
  let completed = 0, conflicts = 0
  for (const req of rows) {
    if (!target || !req.plannedDate || !outside(req.plannedDate, target)) continue
    if (req.parentId && req.state === 'done') {
      completed++
      if (!includeCompleted) continue
    }
    conflicts++
    const date = resolveDate(req.plannedDate, target, method)
    if (date !== req.plannedDate) scheduleById[req.id] = plannedSlot(req, date)
  }
  return { scheduleById, completed, conflicts }
}

export function timeScale(versions: Version[], plans: string[], width: number) {
  const unique = (dates: string[]) => [...new Set(dates.filter(Boolean))].sort()
  const points = unique(plans)
  const days = unique([...versions.flatMap(v => [v.startDate, v.releaseDate]), ...points])
  const first = days[0], last = days.at(-1)
  const across = first?.slice(0, 7) !== last?.slice(0, 7)
  const years = first?.slice(0, 4) !== last?.slice(0, 4)
  const origin = parseISO(first || '')
  const span = last ? differenceInCalendarDays(parseISO(last), origin) : 0
  function position(day: string) {
    return span ? 100 * differenceInCalendarDays(parseISO(day), origin) / span : 50
  }
  const ticks = new Set<string>(first && last ? [first, last] : [])
  const gap = across ? (years ? 84 : 46) : 26
  for (const date of [...points, ...days]) {
    if ([...ticks].every(other => Math.abs(position(date) - position(other)) * width >= gap * 100)) ticks.add(date)
  }
  const label = (day: string) => years ? day.slice(2).replaceAll('-', '/') : across ? day.slice(5).replace('-', '/') : String(+day.slice(8))
  const month = (day: string) => format(parseISO(day), t('yyyy 年 M 月'))
  return { points, ticks: [...ticks].sort(), label, position, period: first ? month(first) + (across && last ? ' – ' + month(last) : '') : '' }
}
