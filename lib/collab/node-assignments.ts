import type { TeamActor, TeamWorkflow } from '../cloud/types'
import type { Policy } from '../orchestration/plan'
import { slotForBot } from '../orchestration/graph'
import { validateApproval } from '../orchestration/registry'
import { matches, type assess } from '../orchestration/risk'

export interface NodeAssignment {
  actorId?: number
  approverId?: number
}

export const allowsHumanExecution = (slot: string) => ['custom', 'sre', 'sql_review', 'review'].includes(slot)

export function eligibleHumans(actors: TeamActor[], teamId: number, cloud: boolean, memberId?: number) {
  return actors.filter(a => a.teamId === teamId && a.enabled && a.kind === 'human' && (cloud ? !!a.userId : a.id === memberId))
}

export function assignmentKey(scope: string, workflowId: number, nodeId: string) {
  return 'railmark.collab.assignment.' + JSON.stringify([scope, workflowId, nodeId])
}

function validate(assignment: NodeAssignment) {
  if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment) ||
    Object.keys(assignment).some(key => !['actorId', 'approverId'].includes(key)) ||
    [assignment.actorId, assignment.approverId].some(id => id !== undefined && (!Number.isSafeInteger(id) || id <= 0)))
    throw Error('节点分工配置无效')
  validateApproval({ id: '', label: '', slot: 'custom', ...assignment })
  return assignment
}

export function readAssignment(key: string) {
  if (typeof localStorage === 'undefined') return {}
  return validate(JSON.parse(localStorage.getItem(key) ?? '{}'))
}

export function saveAssignment(key: string, assignment: NodeAssignment) {
  localStorage.setItem(key, JSON.stringify(validate(assignment)))
}

// A local workflow default has lower priority than the business line and
// requirement policies. The resolver still checks pool, capability and separation.
export function assignmentDefaults(scope: string, flow: TeamWorkflow, actors: TeamActor[], humans: TeamActor[],
  risk: ReturnType<typeof assess>, defaults: Policy = {}, policy: Policy = {}) {
  const bindings = { ...defaults.bindings }
  const approvals = { ...defaults.approvals }
  for (const { id, data } of flow.nodes) {
    if (data.kind === 'trigger' || !matches(data.condition, risk)) continue
    const assignment = readAssignment(assignmentKey(scope, flow.id, id))
    const actorId = (policy.bindings?.[id] ?? bindings[id]) == null ? assignment.actorId : undefined
    const approverId = (policy.approvals?.[id] ?? approvals[id]) == null ? assignment.approverId : undefined
    if ([actorId, approverId].some(id => id && !humans.some(a => a.id === id))) throw Error('节点成员无法在当前团队执行，请重新选择')
    if (actorId) {
      const bot = actors.find(a => a.id === data.botActorId && a.teamId === flow.teamId && a.kind === 'bot')
      if (data.kind !== 'review' && (!bot || !allowsHumanExecution(slotForBot(bot)))) throw Error('该节点须由 Bot 执行')
      bindings[id] = actorId
    }
    if (approverId) approvals[id] = approverId
  }
  return { ...defaults, bindings, approvals }
}
