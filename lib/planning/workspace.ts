import { t } from '../i18n'
import { useTeamStore } from '../cloud/team-store'
import type { Requirement, Version, Workspace } from '../mygo'
import { REQUIREMENT_CATEGORIES, requirementDirectionLabel } from '../constants'
import type { Planning, Command } from './types'

export type Board = Workspace & { planning: Planning }
export const nextId = (items: { id: number }[]) => items.reduce((n, x) => Math.max(n, x.id), 0) + 1
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message)
}

export function actor(id: number, human = true) {
  const { actors, activeTeamId } = useTeamStore.getState()
  const person = actors.find((a) => a.teamId === activeTeamId && a.id === id)
  check(person?.enabled && (!human || person.kind === 'human'), t('成员已停用或不属于当前团队'))
  return person
}

export function admin() {
  const { teams, activeTeamId } = useTeamStore.getState()
  const role = teams.find((t) => t.id === activeTeamId)?.role
  check(role === 'admin' || role === 'owner', t('仅管理员可修改团队规划'))
}

export function open(data: Workspace, id: number) {
  const version = data.versions.find((v) => v.id === id)
  check(version?.state === 'open', t('版本不存在或已发布，请先重新打开'))
  return version
}

export function validDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  )
}
export function validSlotTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}
export function outside(date: string, v: Version) {
  return !!date && !!((v.startDate && date < v.startDate) || (v.releaseDate && date > v.releaseDate))
}

export function normalize(raw: string) {
  return requirementDirectionLabel(raw.normalize('NFKC').trim().replace(/\s+/g, ' '))
}

function resolveLine(p: Planning, name: string, migrate: boolean) {
  const clean = normalize(name)
  if (!clean) return 0
  const existing = p.lines.find((l) => l.name.toLowerCase() === clean.toLowerCase())
  if (existing) return existing.id
  if (!migrate) admin()
  const id = nextId(p.lines)
  p.lines.push({ id, name: clean, tone: 'indigo', description: '', ownerId: 0, archivedAt: '' })
  return id
}

export function prepare<T extends Workspace>(data: T): T & Board {
  const p = (data.planning ??= { revision: 0, lines: [], assignments: [], goals: [], handoffs: [] } as Planning)
  const { actors, activeTeamId } = useTeamStore.getState()
  const byId = new Map(actors.filter((a) => a.teamId === activeTeamId).map((a) => [a.id, a]))
  const lines = new Map(p.lines.map((l) => [l.id, l.name]))
  const goals = new Set(p.goals.map((g) => g.businessLineId + '/' + g.versionId))
  for (const v of data.versions) {
    if (!v.revision) v.revision = 1
  }
  for (const r of data.requirements) {
    if (!r.revision) r.revision = 1
    if (r.assigneeActorId == null && r.assignee) {
      const matches = [...byId.values()].filter((a) => a.displayName === r.assignee)
      r.assigneeActorId = matches.length === 1 ? matches[0].id : 0
    }
    if (r.assigneeActorId) r.assignee = byId.get(r.assigneeActorId)?.displayName ?? r.assignee
    if (r.businessLineId == null) {
      r.businessLineId = resolveLine(p, r.direction || '', true)
      lines.set(r.businessLineId, normalize(r.direction || ''))
    }
    if (r.businessLineId) r.direction = lines.get(r.businessLineId) ?? r.direction
    const key = r.businessLineId + '/' + r.versionId
    if (!r.parentId && r.businessLineId && r.versionId && !goals.has(key)) {
      p.goals.push({ businessLineId: r.businessLineId, versionId: r.versionId, ownerId: 0, goal: '' })
      goals.add(key)
    }
  }
  return data as T & Board
}

export function validateIssue(data: Board, r: Requirement, prev?: Requirement) {
  check(r.title.trim(), t('请填写需求标题'))
  check(!r.category || REQUIREMENT_CATEGORIES.some(c => c.value !== 'uncategorized' && c.value === r.category), t('请选择有效的需求类型'))
  if (prev?.versionId) open(data, prev.versionId)
  if (r.versionId) open(data, r.versionId)
  if (prev) check(prev.parentId === r.parentId, t('不能更换父需求'))
  if (r.parentId) {
    const parent = data.requirements.find((i) => i.id === r.parentId)
    check(parent && !parent.parentId, t('父需求不存在或不支持二级子任务'))
    if (prev) check(r.versionId === parent.versionId && r.businessLineId === parent.businessLineId, t('请移动父需求'))
    r.versionId = parent.versionId
    r.direction = parent.direction
    r.businessLineId = parent.businessLineId
    if (!prev && !r.squadId) r.squadId = parent.squadId
  } else if (!r.businessLineId || (prev && prev.direction !== r.direction && prev.businessLineId === r.businessLineId)) {
    r.businessLineId = resolveLine(data.planning, r.direction, false)
  }
  if (r.businessLineId && r.businessLineId !== prev?.businessLineId) {
    const line = data.planning.lines.find((l) => l.id === r.businessLineId)
    check(line && !line.archivedAt, t('业务线已归档或不存在'))
    r.direction = line.name
  }
  if (r.assigneeActorId && r.assigneeActorId !== prev?.assigneeActorId)
    r.assignee = actor(r.assigneeActorId, false).displayName
  if (r.productActorId && r.productActorId !== prev?.productActorId) actor(r.productActorId)
  if (r.engineerId && r.engineerId !== prev?.engineerId) actor(r.engineerId)
  if (r.squadId && r.squadId !== prev?.squadId)
    check(
      useTeamStore.getState().squads.some((s) => s.id === r.squadId),
      t('小队不存在'),
    )
  if (r.plannedDate) check(validDate(r.plannedDate), t('计划日无效'))
  if (r.plannedStartTime) check(validSlotTime(r.plannedStartTime), t('计划时段无效'))
  if (r.plannedEndTime) {
    check(validSlotTime(r.plannedEndTime) && !!r.plannedStartTime && r.plannedEndTime > r.plannedStartTime, t('计划时段无效'))
  }
}

export function change(data: Board, r: Requirement, patch: Partial<Requirement>) {
  const next = { ...r, ...patch }
  validateIssue(data, next, r)
  Object.assign(r, next, { revision: (r.revision ?? 0) + 1, updatedAt: new Date().toISOString() })
}

export function batch(data: Board, cmd: Extract<Command, { kind: 'batch' }>) {
  const ids = new Set(cmd.ids)
  const selected = data.requirements.filter((r) => ids.has(r.id))
  check(ids.size && selected.length === ids.size, t('需求已变化'))
  const moving = cmd.versionId !== undefined || cmd.businessLineId !== undefined
  if (moving)
    check(
      selected.every((r) => !r.parentId || ids.has(r.parentId)),
      t('子任务请随父需求一起移动'),
    )
  const affected = data.requirements.filter((r) => ids.has(r.id) || (moving && ids.has(r.parentId)))
  const schedule = cmd.scheduleById
  if (schedule) {
    const eligible = new Set(affected.map(r => String(r.id)))
    check(cmd.versionId !== undefined && cmd.dates === 'keep' && Object.keys(schedule).every(id => eligible.has(id)), t('需求已变化'))
  }
  for (const r of affected.sort((a, b) => a.parentId - b.parentId)) {
    const patch: Partial<Requirement> = {}
    if (cmd.businessLineId !== undefined && cmd.businessLineId !== r.businessLineId)
      Object.assign(patch, { businessLineId: cmd.businessLineId, direction: '' })
    if (cmd.versionId !== undefined) {
      patch.versionId = cmd.versionId
      if (cmd.versionId && r.plannedDate) {
        const v = open(data, cmd.versionId)
        if (outside(r.plannedDate, v)) {
          check(cmd.dates, t('计划日越界，请选择保留、清空或改期'))
          if (cmd.dates === 'clear') Object.assign(patch, { plannedDate: '', plannedStartTime: '', plannedEndTime: '' })
          if (cmd.dates === 'clamp') patch.plannedDate = r.plannedDate < v.startDate ? v.startDate : v.releaseDate
        }
      }
    }
    if (ids.has(r.id)) {
      if (cmd.assigneeActorId !== undefined)
        Object.assign(patch, {
          assigneeActorId: cmd.assigneeActorId,
          assignee: cmd.assigneeActorId ? actor(cmd.assigneeActorId).displayName : '',
        })
      if (cmd.squadId !== undefined) patch.squadId = cmd.squadId
      if (cmd.plannedDate !== undefined) {
        patch.plannedDate = cmd.plannedDate
        if (!cmd.plannedDate) {
          patch.plannedStartTime = ''
          patch.plannedEndTime = ''
        }
      }
      if (cmd.plannedStartTime !== undefined) patch.plannedStartTime = cmd.plannedStartTime
      if (cmd.plannedEndTime !== undefined) patch.plannedEndTime = cmd.plannedEndTime
      if (patch.plannedStartTime === '') patch.plannedEndTime = ''
    }
    if (schedule && Object.hasOwn(schedule, r.id)) {
      const { plannedDate, plannedStartTime, plannedEndTime } = schedule[r.id]
      check([plannedDate, plannedStartTime, plannedEndTime].every(v => typeof v === 'string') &&
        (plannedDate || (!plannedStartTime && !plannedEndTime)), t('计划时段无效'))
      Object.assign(patch, { plannedDate, plannedStartTime, plannedEndTime })
    }
    if (Object.entries(patch).some(([key, value]) => r[key as keyof Requirement] !== value)) change(data, r, patch)
  }
}
