import { t } from '../i18n'
import { openDesktopSpace } from '../cloud/desktop-profile'
import { configureLocal } from '../cloud/local-git-bridge'
import { Desk, type SaveRequirementInput, type Workspace } from '../mygo'
import { useTeamStore } from '../cloud/team-store'
import { generation, ensureCurrent } from '../cloud/scope'
import { apply } from './apply'
import { rosterPatch, syncRoster, type Profiles } from './roster'
import { check, prepare } from './workspace'
import type { Command, Goal, Planning } from './types'

type Local = Workspace & { planning: Planning & { profiles: Profiles } }
export async function desktopRead() {
  const token = generation()
  const { activeTeamId: id } = useTeamStore.getState()
  const key = await openDesktopSpace(id, () => ensureCurrent(token))
  ensureCurrent(token)
  await configureLocal(id)
  ensureCurrent(token)
  const raw: Local = JSON.parse(await Desk.readPlanning(id, key))
  ensureCurrent(token)
  // An older desktop process may still be serving JSON aggregates as strings.
  const planning = raw.planning
  for (const field of ['lines', 'goals', 'assignments', 'handoffs'] as const) {
    const value: unknown = planning[field]
    if (typeof value === 'string') planning[field] = JSON.parse(value)
    check(Array.isArray(planning[field]), t('无法读取本地规划数据 · ') + field)
  }
  if (typeof planning.profiles === 'string') planning.profiles = JSON.parse(planning.profiles)
  syncRoster(planning.profiles)
  return prepare(raw)
}

function diff<T extends { id: number }>(before: T[], after: T[]) {
  const old = new Map(before.map((x) => [x.id, JSON.stringify(x)]))
  return after.filter((x) => old.get(x.id) !== JSON.stringify(x))
}
const goalKey = (g: Goal) => g.businessLineId + '/' + g.versionId

export async function desktopPlan(cmd: Command, expected: number, key: string) {
  const token = generation()
  const teamId = useTeamStore.getState().activeTeamId
  const data = await desktopRead()
  ensureCurrent(token)
  const old = structuredClone(data)
  const p = data.planning
  apply(data, cmd, expected)
  rosterPatch(p.profiles, cmd)
  const byId = new Map(old.requirements.map((r) => [r.id, r.revision]))
  const issues = data.requirements.filter((x) => byId.get(x.id) !== x.revision)
  const saved = diff(old.planning.assignments, p.assignments)
  const unchanged = new Set(p.assignments.filter((x) => !saved.includes(x)).map((a) => a.id))
  const goals = new Set(p.goals.map(goalKey))
  const oldGoals = new Map(old.planning.goals.map((g) => [goalKey(g), JSON.stringify(g)]))
  const events = p.handoffs.slice(old.planning.handoffs.length)
  const delta = {
    key,
    expected,
    issues: issues.map(({ projects: _, ...fields }) => fields),
    profiles: p.profiles,
    message: events.length ? t('本地记录 · ') + events[0].actorName + ' · ' + events[0].action : t('调整需求规划'),
    versions: diff(old.versions, data.versions),
    lines: diff(old.planning.lines, p.lines),
    goals: p.goals.filter((g) => oldGoals.get(goalKey(g)) !== JSON.stringify(g)),
    removedGoals: old.planning.goals.filter((g) => !goals.has(goalKey(g))),
    assignments: saved,
    removed: old.planning.assignments.filter((a) => !unchanged.has(a.id)).map((a) => a.id),
    events,
  }
  await Desk.commitPlanning(teamId, JSON.stringify(delta))
  ensureCurrent(token)
  return desktopRead()
}

export async function desktopPatch(id: number, fields: Partial<SaveRequirementInput>, child = false) {
  const data = await desktopRead()
  const r = data.requirements.find((x) => x.id === id)
  check(r, t('需求不存在'))
  const input = child
    ? {
        ...r,
        id: 0,
        parentId: id,
        projects: [],
        background: '',
        implementation: '',
        scope: '',
        acceptance: '',
        sourceUrl: '',
        labels: [],
        state: 'todo',
        engineerId: 0,
        productActorId: 0,
        plannedDate: '',
        revision: 0,
      }
    : r
  const token = generation()
  await Desk.saveRequirement({ ...input, ...fields })
  ensureCurrent(token)
  return desktopRead()
}

export async function reloadDesktop(operation: Promise<unknown>) {
  const token = generation()
  await operation
  ensureCurrent(token)
  return desktopRead()
}
