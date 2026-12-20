import { t } from '../../../lib/i18n'
import type { TeamActor } from '../../../lib/cloud/types'
import { overloads } from '../../../lib/planning/capacity'
import type { Requirement, Workspace, Version } from '../../../lib/mygo'
import type { Assignment } from '../../../lib/planning/types'

export function memberLabel(actor: TeamActor) {
  return `${actor.displayName} · #${actor.id}${!actor.enabled ? t(' · 已停用') : actor.userId ? '' : t(' · 占位')}`
}

export function pendingAssignment(versionId: number, actorId: number, squadId = 0): Assignment {
  return { id: 0, revision: 0, versionId, actorId, squadId, role: '', startDate: '', endDate: '', percent: 0 }
}

export function scheduledDates(version?: Version) {
  return { startDate: version?.startDate || '', endDate: version?.releaseDate || '', percent: 100 }
}

export function describeAssignment(row: Assignment) {
  return row.percent ? t('{0} 至 {1} · {2}%', row.startDate, row.endDate, row.percent) : t('待排时间')
}

export function isOpenTask(item: Requirement) {
  return item.state !== 'done' && item.state !== 'canceled'
}

export interface StaffRow {
  actorId: number
  member?: TeamActor
  version?: Version
  versionId: number
  work: Requirement[]
  assignments: Assignment[]
  issues: ReturnType<typeof overloads>
}

export function staffRows(data: Workspace, actors: TeamActor[], day = '') {
  const versions = new Map(data.versions.map(v => [v.id, v]))
  const members = new Map(actors.map(a => [a.id, a]))
  const rows = new Map<string, StaffRow>()
  const assignments = data.planning?.assignments ?? []

  function row(actorId: number, versionId: number) {
    const key = `${actorId}:${versionId}`
    let match = rows.get(key)
    if (!match) {
      match = { actorId, member: members.get(actorId), version: versions.get(versionId), versionId,
        work: [], assignments: [], issues: [] }
      rows.set(key, match)
    }
    return match
  }

  const onDay = (entry: { startDate: string, endDate: string }) =>
    !day || (entry.startDate <= day && entry.endDate >= day)
  const source = new Map<number, StaffRow>()
  for (const entry of assignments) {
    if (!onDay(entry)) continue
    const target = row(entry.actorId, entry.versionId)
    target.assignments.push(entry)
    source.set(entry.id, target)
  }
  for (const item of data.requirements) {
    if (!isOpenTask(item) || members.get(item.assigneeActorId ?? 0)?.kind === 'bot') continue
    row(item.assigneeActorId || 0, item.versionId).work.push(item)
  }
  for (const issue of overloads(assignments, data.versions)) {
    if (!onDay(issue)) continue
    for (const target of new Set(issue.ids.map(id => source.get(id)))) target?.issues.push(issue)
  }
  return Array.from(rows.values()).sort((a, b) => a.actorId - b.actorId || a.versionId - b.versionId)
}
