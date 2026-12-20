import { t } from '../i18n'
import type { Version } from '../mygo'
import type { Assignment, Command } from './types'
import { actor, check, open, outside, validDate, type Board } from './workspace'
import { useTeamStore } from '../cloud/team-store'

const shift = (date: string, days: number) => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
interface Conflict {
  actorId: number
  startDate: string
  endDate: string
  percent: number
  ids: number[]
}

export function overloads(assignments: Assignment[], versions: Version[]): Conflict[] {
  const active = new Set(versions.filter((v) => v.state === 'open').map((v) => v.id))
  const people = new Map<number, Assignment[]>()
  for (const row of assignments) {
    if (!row.startDate || !active.has(row.versionId)) continue
    const list = people.get(row.actorId) ?? []
    list.push(row)
    people.set(row.actorId, list)
  }
  const result: Conflict[] = []
  for (const [actorId, rows] of people) {
    const dates = [...new Set(rows.flatMap((r) => [r.startDate, shift(r.endDate, 1)]))].sort()
    for (const [index, startDate] of dates.entries()) {
      const sources = rows.filter((r) => r.startDate <= startDate && r.endDate >= startDate)
      const percent = sources.reduce((total, r) => total + r.percent, 0)
      if (percent <= 100) continue
      const ids = sources.map((r) => r.id).sort((a, b) => a - b)
      const endDate = shift(dates[index + 1], -1)
      const prev = result.at(-1)
      if (prev?.actorId === actorId && prev.percent === percent && shift(prev.endDate, 1) === startDate &&
          prev.ids.length === ids.length && prev.ids.every((id, i) => id === ids[i])) {
        prev.endDate = endDate
      } else result.push({ actorId, startDate, endDate, percent, ids })
    }
  }
  return result
}

export function assign(data: Board, cmd: Extract<Command, { kind: 'assign' }>) {
  const p = data.planning
  const removed = new Set([...cmd.remove, ...cmd.save.filter((r) => r.id).map((r) => r.id)])
  for (const id of removed) {
    const row = p.assignments.find((r) => r.id === id)
    check(row, t('安排已移除'))
    open(data, row.versionId)
  }
  const rows = p.assignments.filter((r) => !removed.has(r.id))
  const changed = new Set<number>()
  const saved = new Set<number>()
  for (const input of cmd.save) {
    const v = open(data, input.versionId)
    const { startDate, endDate, percent, actorId, versionId, squadId } = input
    actor(actorId)
    const prior = p.assignments.find((r) => r.id === input.id)
    if (input.id)
      check(
        prior && prior.revision === input.revision && prior.versionId === versionId && !changed.has(input.id),
        t('安排修订冲突'),
      )
    if (squadId && squadId !== prior?.squadId)
      check(
        useTeamStore.getState().squads.some((s) => s.id === squadId && s.actorIds.includes(actorId)),
        t('小队名单已变化'),
      )
    const same = rows.filter((x) => x.actorId === actorId && x.versionId === versionId)
    if (!startDate && !endDate && !percent) check(!same.some((r) => !r.startDate), t('已有待排时间的名单项'))
    else {
      check(Number.isInteger(percent) && percent >= 1 && percent <= 100, t('投入比例必须为 1–100 的整数'))
      check(validDate(startDate) && validDate(endDate) && endDate >= startDate, t('日期区间无效'))
      check(!outside(startDate, v) && !outside(endDate, v), t('参与日期超出版本窗口'))
      check(
        !same.some((r) => r.startDate && r.startDate <= endDate && r.endDate >= startDate),
        t('同版时间重叠，请修改或拆分已有安排'),
      )
    }
    const id = input.id || crypto.getRandomValues(new Uint32Array(1))[0] + 1
    check(!changed.has(id) && (input.id || !p.assignments.some(a=>a.id===id)), t('重复的人员安排'))
    changed.add(id)
    if (
      !prior ||
      prior.actorId !== actorId ||
      startDate < prior.startDate ||
      endDate > prior.endDate ||
      percent > prior.percent
    )
      saved.add(id)
    rows.push({ ...input, id, revision: (prior?.revision ?? 0) + 1 })
  }
  const conflict = overloads(rows, data.versions).find((c) => c.ids.some((id) => saved.has(id)))
  if (conflict && !cmd.confirmOverload)
    throw new Error(t('{0} 至 {1} 投入 {2}%，请确认超配', conflict.startDate, conflict.endDate, conflict.percent))
  p.assignments = rows
}
