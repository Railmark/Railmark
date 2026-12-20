import { t } from '../../../lib/i18n'
import type { Workspace } from '../../../lib/mygo'
import { activeRound } from '../../../lib/planning/handoff'
import { overloads } from '../../../lib/planning/capacity'
import { describeAssignment, isOpenTask } from './staffing-data'

export function departurePreview(data: Workspace, actorId: number, replacementId: number, date: string) {
  const planning = data.planning
  const versions = new Map(data.versions.map(v => [v.id, v]))
  const versionName = (id: number) => versions.get(id)?.name || t('待核对 #{0}', id)
  const open = (id: number) => versions.get(id)?.state !== 'released'
  const lines = planning?.lines ?? []
  const goals = planning?.goals ?? []
  const rows = planning?.assignments ?? []
  const future = rows.filter(a => a.actorId === actorId && open(a.versionId) && (!a.endDate || a.endDate >= date))
  const assigned = rows.filter(a => a.actorId === replacementId && open(a.versionId))
  const transfer = future.map(a => ({
    ...a, actorId: replacementId, startDate: a.startDate && a.startDate < date ? date : a.startDate,
  }))
  const obligations = [
    ...data.versions.filter(v => open(v.id) && v.ownerId === actorId).map(v => t('版本 · {0}', v.name)),
    ...lines.filter(l => !l.archivedAt && l.ownerId === actorId).map(l => t('业务线 · {0}', l.name)),
    ...goals.filter(g => open(g.versionId) && g.ownerId === actorId).map(g =>
      t('目标 · {0} / {1} · {2}', versionName(g.versionId), lines.find(l => l.id === g.businessLineId)?.name || t('待核对'), g.goal || t('待定'))),
  ]
  for (const task of data.requirements) {
    if (task.state === 'canceled') continue
    const current = open(task.versionId) && isOpenTask(task)
    const event = planning && activeRound(planning, task.id)
    const roles = [
      current && task.assigneeActorId === actorId && t('负责人'),
      (event?.engineerId ?? (current && task.engineerId)) === actorId && t('研发接收'),
      (event?.productActorId ?? (current && task.productActorId)) === actorId && t('产品确认'),
      event && [event.engineerId, event.productActorId].includes(actorId) &&
        (open(task.versionId) ? t('在途交接') : t('在途交接（版本已冻结，重开时核对接替人）')),
    ].filter(Boolean)
    if (roles.length) obligations.push(`${task.key} · ${task.title} · ${roles.join('、')}`)
  }
  const overlap = assigned.find(a => transfer.some(b => b.versionId === a.versionId &&
    (!a.startDate || !b.startDate ? a.startDate === b.startDate : a.startDate <= b.endDate && a.endDate >= b.startDate)))
  const overload = replacementId && overloads([...assigned, ...transfer], data.versions)
    .find(c => c.ids.some(id => transfer.some(a => a.id === id)))
  const problem = overlap ? t('接替人在 {0} 已有安排，{1}。', versionName(overlap.versionId), describeAssignment(overlap))
    : overload ? t('接替人 {0} 至 {1} 将超配至 {2}%。', overload.startDate, overload.endDate, overload.percent) : ''
  return {
    obligations,
    future: transfer.map(a => `${versionName(a.versionId)} · ${a.role || t('职责待定')} · ${describeAssignment(a)}`),
    problem,
  }
}
