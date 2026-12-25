import { t } from '@/lib/i18n'
import { differenceInCalendarDays, differenceInCalendarMonths, endOfMonth, format, parseISO } from 'date-fns'
import { normalizeDirectionName, UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import { priorityRank } from '@/lib/constants'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { dashboardVersions, isVersionSortMode } from '@/lib/version-order'
import { topLevelRequirements } from '@/lib/workspace-data'

export const views = { get list() { return t('版本列表') }, get schedule() { return t('发布排期') }, get business() { return t('业务看板') } }
export const statuses = { get all() { return t('全部状态') }, get open() { return t('进行中') }, get attention() { return t('需关注') }, get released() { return t('已发布') } }
export type BoardView = keyof typeof views
export type HealthFilter = keyof typeof statuses
export type Row = ReturnType<typeof summarize>
export type Preview = { versionId: number, direction?: string, issueId?: number, list?: 'pending' | 'all' }

export function directionOf(item: Requirement) {
  return normalizeDirectionName(item.direction) || UNASSIGNED_DIRECTION
}

export function directionTitle(name: string) {
  return name === UNASSIGNED_DIRECTION ? t('未归属业务线') : name
}

export function needsAttention({ version }: Pick<Row, 'version'>) {
  return version.state === 'open' && ['at_risk', 'off_track'].includes(version.health)
}

export function summarize(version: Version, items: Requirement[]) {
  const active = items.filter(item => item.state !== 'canceled')
  const done = active.filter(item => item.state === 'done').length
  const pending = active.filter(item => item.state !== 'done')
    .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority) || a.sortOrder - b.sortOrder || a.id - b.id)
  const projects = new Map(items.flatMap(item => item.projects.map(p => [p.projectId, p.projectName] as const)))
  return { version, items, done, total: active.length, pending, projects, directions: [...new Set(items.map(directionOf))] }
}

export function boardData(data: Workspace, direction: string, status: HealthFilter) {
  const versions = dashboardVersions(data.versions, isVersionSortMode(data.versionSortMode) ? data.versionSortMode : 'custom')
  const requirements = topLevelRequirements(data.requirements).filter(r => !direction || directionOf(r) === direction)
  const byVersion = Map.groupBy(requirements, r => r.versionId)
  const scoped = versions.filter(v => !direction || byVersion.has(v.id)).map(v => summarize(v, byVersion.get(v.id) ?? []))
  const open = scoped.filter(row => row.version.state === 'open')
  const released = scoped.filter(row => row.version.state === 'released')
  const attention = open.filter(needsAttention)
  const rows = { all: scoped, open, released, attention }[status]
  const risks = rows.filter(needsAttention).sort((a, b) =>
    (a.version.releaseDate || 'z').localeCompare(b.version.releaseDate || 'z'))
  const groups = new Map<string, Row[]>()
  for (const { version, items } of rows) {
    for (const [name, subset] of Map.groupBy(items, directionOf)) {
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name)!.push(summarize(version, subset))
    }
  }
  return { rows, risks, groups, counts: { all: scoped.length, open: open.length, released: released.length, attention: attention.length } }
}

export function dateLabel(iso: string) {
  return iso ? iso.slice(5).replace('-', '/') : t('未排期')
}

export function dueLabel(v: Version, today: string) {
  if (v.state === 'released') return t('已发布')
  if (!v.releaseDate) return ''
  const days = differenceInCalendarDays(parseISO(v.releaseDate), parseISO(today))
  if (days < 0) return t('超期 {0} 天', -days)
  if (!days) return t('今天到期')
  return days === 1 ? t('明天到期') : t('还剩 {0} 天', days)
}

export function monthBounds(month: string) {
  const first = month + '-01'
  const last = endOfMonth(parseISO(first))
  return { first, last: format(last, 'yyyy-MM-dd'), count: last.getDate() }
}

// For an empty month, the nearest occupied month is always a range endpoint.
export function nearestScheduleMonth(rows: Row[], month: string, today: string) {
  const current = parseISO(month + '-01')
  let nearest = ''
  let distance = Infinity
  for (const { version } of rows) {
    const dates = [version.startDate, version.releaseDate]
    if (isOverdue(version, today)) dates.push(today)
    for (const date of dates) {
      if (!date) continue
      const gap = Math.abs(differenceInCalendarMonths(parseISO(date), current))
      const candidate = date.slice(0, 7)
      if (gap && (gap < distance || (gap === distance && candidate < nearest))) {
        nearest = candidate
        distance = gap
      }
    }
  }
  return nearest
}

function isOverdue(v: Version, today: string) {
  return v.state === 'open' && v.health === 'off_track' && !!v.releaseDate && v.releaseDate < today
}

// Positions are measured in day cells. A missing endpoint is a milestone, never a guessed duration.
export function scheduleSpan(v: Version, bounds: ReturnType<typeof monthBounds>, today: string) {
  const { first, last, count } = bounds
  const from = v.startDate || v.releaseDate
  const to = v.releaseDate || v.startDate
  if (!from) return { kind: 'unscheduled' } as const
  const overdue = isOverdue(v, today)
  const until = overdue ? today : to
  if (from > last || until < first) return null
  const center = (date: string) => date < first ? 0 : date > last ? count : Number(date.slice(-2)) - 0.5
  const start = center(from), end = center(to)
  return {
    kind: 'scheduled' as const, start, end,
    startVisible: from >= first, endVisible: to <= last && to >= first,
    delayEnd: center(until), daysLate: overdue ? differenceInCalendarDays(parseISO(today), parseISO(to)) : 0,
  }
}
