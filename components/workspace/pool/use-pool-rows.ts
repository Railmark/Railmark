import { useMemo } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { appLocale } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import type { VersionFilters } from '../version/version-list-state'
import { priorityRank, REQUIREMENT_STATES } from '@/lib/constants'
import { useGitChecks } from '@/lib/git-checks'
import { buildSubIssueMap, deliveryIssues, topLevelRequirements } from '@/lib/workspace-data'
import { groupRequirements } from '../requirement/requirement-list'
import { directions, filterRequirements } from '../version/requirement-filters'

export type PoolOrder = 'priority' | 'date' | 'state'

export function useRows(data: Workspace, filters: VersionFilters, orderBy: PoolOrder) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const checks = useGitChecks(s => s.checks)
  return useMemo(() => {
    const versions = new Map(data.versions.map(v => [v.id, v]))
    const roots = topLevelRequirements(data.requirements)
    const children = buildSubIssueMap(data.requirements)
    const summary = directions(roots)
    const issues = new Set(data.requirements.filter(r => r.projects.some(p =>
      deliveryIssues(p, checks[p.directoryId]?.status).length)).map(r => r.parentId || r.id))
    const attention = issues.size ? issues : new Set(data.requirements.filter(r => r.projects.some(p =>
      !p.branch || (p.state !== 'done' && p.state !== 'merged'))).map(r => r.parentId || r.id))
    const { filtered, calendar, counts } = filterRequirements(roots, children, filters, attention, data.versions, data, actors, true)
    filtered.sort((a, b) => (orderBy === 'date' ? (a.plannedDate || 'z').localeCompare(b.plannedDate || 'z') : 0)
      || (orderBy === 'state' ? REQUIREMENT_STATES.findIndex(s => s.id === a.state) - REQUIREMENT_STATES.findIndex(s => s.id === b.state) : 0)
      || priorityRank(a.priority) - priorityRank(b.priority) || a.id - b.id)
    const groups = groupRequirements(filtered, filters.groupBy, squads)
    const ordered = groups.flatMap(g => g.items)
    const order = new Map(ordered.map((r, i) => [r.id, i]))
    calendar.sort((a, b) => (order.get(a.parentId || a.id) ?? 0) - (order.get(b.parentId || b.id) ?? 0))
    return { versions, versionNames: new Map(data.versions.map(v => [v.id, v.name])), checks, children, summary,
      hasIssues: !!issues.size, attention: attention.size, calendar, counts, groups, rows: ordered }
  }, [data, filters, orderBy, actors, squads, checks, appLocale])
}
