import type { EventInput } from '@fullcalendar/react'
import { normalizeDirectionName } from '../../../lib/business-lines'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement, Version } from '../../../lib/mygo'
import { deliveryIssues } from '../../../lib/workspace-data'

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

export function saveScheduleDate(id: number, dateStr: string): Record<number, string> {
  const next = { ...readScheduleMap(), [id]: dateStr }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next))
  }
  return next
}

export function isoDatePrefix(value?: string): string {
  const clean = value?.trim() ?? ''
  const match = clean.match(/^(\d{4}-\d{2}-\d{2})/)
  return match ? match[1] : ''
}

function defaultDateFor(req: Requirement, version: Version | undefined, index: number): string {
  const release = isoDatePrefix(version?.releaseDate)
  const start = isoDatePrefix(version?.startDate)
  const updated = isoDatePrefix(req.updatedAt)
  if (updated) return updated
  if (release) return release
  if (start) return start
  const today = new Date()
  today.setDate(today.getDate() + (index % 5))
  return today.toISOString().slice(0, 10)
}

export function buildCalendarEvents({
  version,
  versions,
  requirements,
  scheduleMap,
  checks,
}: {
  version?: Version
  versions?: Version[]
  requirements: Requirement[]
  scheduleMap: Record<number, string>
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
        title: `${v.name} 开始`,
        start,
        allDay: true,
        editable: false,
        extendedProps: { milestone: true },
      })
    }
    if (release) {
      items.push({
        id: `milestone-release-${v.id}`,
        title: `${v.name} 发版日`,
        start: release,
        allDay: true,
        editable: false,
        extendedProps: { milestone: true },
      })
    }
  }

  requirements.forEach((req, idx) => {
    const ownerVersion = versionById.get(req.versionId) ?? version ?? allVersions[0]
    const date = scheduleMap[req.id] || defaultDateFor(req, ownerVersion, idx)
    const hasIssues = req.projects.some(p => deliveryIssues(p, checks[p.directoryId]?.status).length > 0)
    const repoName = req.projects[0]?.projectName ?? ''
    const direction = normalizeDirectionName(req.direction)
    items.push({
      id: `req-${req.id}`,
      title: req.title,
      start: date,
      allDay: true,
      editable: true,
      extendedProps: {
        reqId: req.id,
        key: req.key,
        state: req.state,
        priority: req.priority,
        direction,
        versionName: allVersions.length > 1 ? ownerVersion?.name ?? '' : '',
        hasIssues,
        repoName,
      },
    })
  })
  return items
}
