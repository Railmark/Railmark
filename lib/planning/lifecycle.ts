import { t } from '../i18n'
import type { Requirement, Version, Workspace } from '../mygo'
import type { Command, Assignment } from './types'
import { assign } from './capacity'
import { actor, change, check, outside, validDate, type Board } from './workspace'
import { transferRound } from './handoff-ownership'
import { activeRound } from './handoff'
import { useTeamStore } from '../cloud/team-store'

export function impact(data: Workspace, v: Version) {
  return {
    assignments: (data.planning?.assignments ?? []).filter(
      (a) => a.versionId === v.id && (outside(a.startDate, v) || outside(a.endDate, v)),
    ),
    issues: data.requirements.filter((r) => r.versionId === v.id && outside(r.plannedDate ?? '', v)),
  }
}

export function availableOwner(id?: number) {
  const { activeTeamId, actors } = useTeamStore.getState()
  return actors.find(a => a.id === id && a.teamId === activeTeamId && a.enabled && a.kind === 'human')
}

export function validateVersion(data: Workspace, v: Version) {
  check(
    v.name.trim() && !data.versions.some((other) => other.id !== v.id && other.name === v.name.trim()),
    t('版本名称为空或重复'),
  )
  check(
    (!v.startDate || validDate(v.startDate)) &&
      (!v.releaseDate || validDate(v.releaseDate)) &&
      (!v.releaseDate || v.startDate <= v.releaseDate),
    t('版本日期无效'),
  )
  if (v.ownerId) actor(v.ownerId)
}

export function adjust(data: Board, cmd: Extract<Command, { kind: 'version' }>) {
  const v = { ...cmd.version }
  const old = data.versions.find((x) => x.id === v.id)
  check(old && old.revision === v.revision, t('版本修订冲突'))
  check(old.state === 'open' || v.state === 'open', t('请先重新打开版本'))
  if (old.state === 'released' && old.ownerId === v.ownerId && !availableOwner(v.ownerId)) v.ownerId = 0
  validateVersion(data, v)
  const { assignments, issues } = impact(data, v)
  if (old.startDate !== v.startDate || old.releaseDate !== v.releaseDate) {
    check(cmd.adjust || !(assignments.length + issues.length), t('版本日期调整导致人员或需求越界，请核对'))
    const clamp = (date: string) =>
      date < v.startDate ? v.startDate : v.releaseDate && date > v.releaseDate ? v.releaseDate : date
    for (const r of issues) change(data, r, { plannedDate: clamp(r.plannedDate!) })
    for (const a of assignments) {
      check(a.startDate <= clamp(a.endDate) && a.endDate >= clamp(a.startDate), t('安排完全超出新窗口，请先移除或手动改期'))
      a.startDate = clamp(a.startDate)
      a.endDate = clamp(a.endDate)
      a.revision++
    }
  }
  Object.assign(old, v, { revision: (old.revision ?? 0) + 1 })
}

export function depart(data: Board, cmd: Extract<Command, { kind: 'depart' }>) {
  const { actorId, replacementId, date } = cmd
  const person = actor(actorId)
  check(
    person.role !== 'owner' ||
      useTeamStore.getState().actors.some((a) => a.enabled && a.role === 'owner' && a.id !== actorId),
    t('不能停用最后一名所有者'),
  )
  check(validDate(date) && actorId !== replacementId, t('交接信息无效'))
  const next = replacementId ? actor(replacementId) : null
  const p = data.planning
  const released = new Set(data.versions.filter((v) => v.state === 'released').map((v) => v.id))
  for (const x of [
    ...p.lines.filter((l) => !l.archivedAt),
    ...data.versions.filter((v) => v.state === 'open'),
    ...p.goals.filter((g) => !released.has(g.versionId)),
  ]) {
    if (x.ownerId === actorId) x.ownerId = replacementId
  }
  for (const r of data.requirements) {
    if (released.has(r.versionId) || r.state === 'canceled') continue
    const round = activeRound(p, r.id)
    const affected = round && [round.engineerId, round.productActorId].includes(actorId)
    const patch: Partial<Requirement> = {}
    if (affected) {
      const product = round.productActorId === actorId ? replacementId : round.productActorId
      const engineer = round.engineerId === actorId ? replacementId : round.engineerId
      p.handoffs.push(transferRound(round, product, engineer, person.displayName + t(' 离队')))
      Object.assign(patch, {productActorId: product, engineerId: engineer})
    }
    if (r.state !== 'done') {
      if (r.assigneeActorId === actorId) Object.assign(patch, {assigneeActorId: replacementId, assignee: next?.displayName ?? ''})
      if (!round && r.engineerId === actorId) patch.engineerId = replacementId
      if (!round && r.productActorId === actorId) patch.productActorId = replacementId
    }
    if (Object.keys(patch).length) change(data, r, patch)
  }
  const save: Assignment[] = []
  const remove: number[] = []
  for (const a of p.assignments) {
    if (a.actorId !== actorId || released.has(a.versionId) || (a.endDate && a.endDate < date)) continue
    if (a.startDate && a.startDate < date)
      save.push({ ...a, endDate: new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10) })
    else remove.push(a.id)
    if (next && cmd.transferAssignments)
      save.push({
        ...a,
        id: 0,
        actorId: replacementId,
        squadId: 0,
        revision: 0,
        startDate: a.startDate && a.startDate < date ? date : a.startDate,
      })
  }
  assign(data, { kind: 'assign', save, remove })
}
