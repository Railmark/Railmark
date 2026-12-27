import { t, appLocale } from '@/lib/i18n'
import { eligibleRecipients } from '@/lib/planning/handoff-ownership'
import { handoffTasks } from '@/lib/planning/handoff-tasks'
import { normalizeDirectionName, UNASSIGNED_DIRECTION } from '@/lib/business-lines'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { outside } from '@/lib/planning/workspace'
import { matchesQuery, requirementMatches } from '@/lib/workspace-data'
import type { VersionFilters } from './version-list-state'

export function lineKey(req: Requirement) {
  return req.businessLineId ? `line:${req.businessLineId}` : normalizeDirectionName(req.direction) || UNASSIGNED_DIRECTION
}

export function directions(items: Requirement[]) {
  const groups = Map.groupBy(items, lineKey)
  const hasUnassigned = groups.delete(UNASSIGNED_DIRECTION)
  const list = [...groups].map(([key, rows]) => ({
    key, name: normalizeDirectionName(rows[0].direction) || t('待核对 #{0}', rows[0].businessLineId), count: rows.length,
  })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, appLocale))
  return { list, hasUnassigned }
}

export function staffingStatus(data: Workspace | null, actors: TeamActor[]) {
  const bots = new Set(actors.filter(actor => actor.kind === 'bot').map(actor => actor.id))
  const byActor = Map.groupBy(data?.planning?.assignments ?? [], row => row.actorId)
  return (req: Requirement, version?: Version) => {
    if (!req.assigneeActorId || !version || bots.has(req.assigneeActorId)) return ''
    const rows = byActor.get(req.assigneeActorId)?.filter(r => r.versionId === version.id)
    if (!rows?.length) return t('未入版')
    const planned = rows.filter(r => r.startDate && r.endDate)
    if (!planned.length) return t('待排时间')
    const date = req.plannedDate
    if (date && !planned.some(r => r.startDate <= date && r.endDate >= date)) {
      return t('超出参与期')
    }
    return ''
  }
}

export function filterRequirements(
  items: Requirement[], children: Map<number, Requirement[]>, filters: VersionFilters,
  attention: Set<number>, versions: Version[], data: Workspace | null, actors: TeamActor[], pool = false,
) {
  const byId = new Map(versions.map(version => [version.id, version]))
  const staffing = staffingStatus(data, actors)
  const waiting = new Set(filters.waiting && data ? handoffTasks(data, eligibleRecipients(actors))
    .filter(task => task.state === 'product' && !task.frozen).map(task => task.item.id) : [])
  const { targetVersionId, actorId, dateStatus, squadId, priority, state, category, direction, projectId } = filters

  function matches(req: Requirement) {
    const v = byId.get(req.versionId)
    if (actorId > 0 && actorId !== req.assigneeActorId) return false
    if (actorId === -1 && (req.assigneeActorId || req.assignee)) return false
    if (actorId === -2 && (!req.assignee || req.assigneeActorId)) return false
    if (squadId === -1 ? req.squadId : squadId && squadId !== req.squadId) return false
    if (filters.waiting && !waiting.has(req.id)) return false
    if (dateStatus === 'missing' && req.plannedDate) return false
    if (dateStatus === 'outside' && !(v && outside(req.plannedDate ?? '', v))) return false
    if (dateStatus === 'staffing' && !staffing(req, v)) return false
    return (requirementMatches(req, filters.query) || (pool && matchesQuery(filters.query, v?.name ?? '')))
      && (state === 'open' ? !['done', 'canceled'].includes(req.state) : state === 'all' || state === req.state)
      && (priority === 'all' || priority === (req.priority || 'none'))
      && (!projectId || req.projects.some(project => project.projectId === projectId))
  }

  // The list groups a matching child under its parent. The calendar uses only the actual matches.
  // The pool categorizes the displayed parent once, including when only a sub-issue matches.
  const counts = new Map<string, number>()
  const calendar: Requirement[] = []
  const filtered = items.filter(item => {
    if (targetVersionId !== -1 && item.versionId !== targetVersionId) return false
    if (direction !== 'all' && direction !== lineKey(item) && direction !== normalizeDirectionName(item.direction)) return false
    if (filters.showIssues && !attention.has(item.id)) return false
    const hits = [item, ...(children.get(item.id) ?? [])].filter(matches)
    if (!hits.length) return false
    if (pool) {
      const type = item.category || 'uncategorized'
      counts.set('all', (counts.get('all') ?? 0) + 1)
      counts.set(type, (counts.get(type) ?? 0) + 1)
      if (category !== 'all' && category !== type) return false
    }
    const shown = pool || category === 'all' ? hits : hits.filter(row => category === (row.category || 'uncategorized'))
    calendar.push(...shown)
    return shown.length > 0
  })
  return { filtered, calendar, counts }
}
