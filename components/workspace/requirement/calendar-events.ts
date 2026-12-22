import { t } from '@/lib/i18n'
import type { EventInput } from '@fullcalendar/react'
import { normalizeDirectionName } from '@/lib/business-lines'
import { defaultEndTime, isoDatePrefix, slotDurationHours, validSlotTime } from '@/lib/calendar-time'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { Requirement, Version } from '@/lib/mygo'
import { deliveryIssues } from '@/lib/workspace-data'
import type { MiniCalendarDotTone } from '@/components/ui/mini-calendar'

const SCHEDULE_KEY = 'railmark.req_schedule.v1'

export function readScheduleMap(): Record<number, string> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(SCHEDULE_KEY)
    return raw ? (JSON.parse(raw) as Record<number, string>) : {}
  } catch {
    return {}
  }
}

export function buildDayDotMap(
  requirements: Requirement[],
  checks: GitChecksByDirectory,
): Map<string, MiniCalendarDotTone> {
  const rank: Record<MiniCalendarDotTone, number> = { muted: 1, success: 2, accent: 3, warning: 4, danger: 5 }
  const dots = new Map<string, MiniCalendarDotTone>()
  for (const req of requirements) {
    const day = isoDatePrefix(req.plannedDate)
    if (!day) continue
    const hasIssues = req.projects.some(p => deliveryIssues(p, checks[p.directoryId]?.status).length > 0)
    let tone: MiniCalendarDotTone = 'muted'
    if (hasIssues || (req.priority === 'urgent' && req.state !== 'done')) tone = 'danger'
    else if (req.state === 'testing') tone = 'warning'
    else if (req.state === 'in_progress' || req.state === 'in_review') tone = 'accent'
    else if (req.state === 'done') tone = 'success'
    const current = dots.get(day)
    if (!current || rank[tone] > rank[current]) dots.set(day, tone)
  }
  return dots
}

export function computeRangeStats(
  requirements: Requirement[],
  startIso: string,
  endIso: string,
): { count: number; hours: number; urgent: number } {
  let count = 0
  let hours = 0
  let urgent = 0
  for (const req of requirements) {
    const day = isoDatePrefix(req.plannedDate)
    if (!day || day < startIso || day > endIso) continue
    count += 1
    hours += slotDurationHours(req.plannedStartTime, req.plannedEndTime)
    if (req.priority === 'urgent' && req.state !== 'done') urgent += 1
  }
  return { count, hours: Math.round(hours * 10) / 10, urgent }
}

export function buildCalendarEvents({
  version,
  versions,
  readOnly,
  requirements,
  checks,
}: {
  version?: Version
  versions?: Version[]
  readOnly?: boolean
  requirements: Requirement[]
  checks: GitChecksByDirectory
}): EventInput[] {
  const allVersions = versions && versions.length > 0 ? versions : version ? [version] : []
  const versionById = new Map(allVersions.map(v => [v.id, v]))
  const items: EventInput[] = []

  for (const v of allVersions) {
    const start = isoDatePrefix(v.startDate)
    const release = isoDatePrefix(v.releaseDate)
    if (start) {
      items.push({
        id: `milestone-start-${v.id}`,
        title: t('{0} 开始', v.name),
        start,
        allDay: true,
        editable: false,
        extendedProps: { milestone: true },
      })
    }
    if (release) {
      items.push({
        id: `milestone-release-${v.id}`,
        title: t('{0} 发版日', v.name),
        start: release,
        allDay: true,
        editable: false,
        extendedProps: { milestone: true },
      })
    }
  }

  requirements.forEach(req => {
    const date = isoDatePrefix(req.plannedDate)
    if (!date) return
    const ownerVersion = versionById.get(req.versionId)
    const hasIssues = req.projects.some(p => deliveryIssues(p, checks[p.directoryId]?.status).length > 0)
    const repoName = req.projects[0]?.projectName ?? ''
    const direction = normalizeDirectionName(req.direction)
    const startTime = validSlotTime(req.plannedStartTime)
    const endTime = startTime ? (validSlotTime(req.plannedEndTime) || defaultEndTime(startTime)) : ''
    const timed = !!startTime && endTime > startTime
    const editable = !readOnly && (!req.versionId || ownerVersion?.state === 'open')

    items.push({
      id: `req-${req.id}`,
      title: req.title,
      start: timed ? `${date}T${startTime}:00` : date,
      end: timed ? `${date}T${endTime}:00` : undefined,
      allDay: !timed,
      editable,
      durationEditable: editable && timed,
      extendedProps: {
        reqId: req.id,
        key: req.key,
        isSubIssue: req.parentId > 0,
        state: req.state,
        priority: req.priority,
        direction,
        assignee: req.assignee,
        versionName: allVersions.length > 1 ? ownerVersion?.name ?? '' : '',
        hasIssues,
        repoName,
        startTime: timed ? startTime : '',
        endTime: timed ? endTime : '',
      },
    })
  })
  return items
}
