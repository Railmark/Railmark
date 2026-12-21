import type { TeamActor } from '../cloud/types'
import type { Step } from './plan'

export function abilities(actor: TeamActor): string[] {
  const config = actor.botConfig
  return [...new Set(actor.kind === 'human' ? actor.jobs ?? [] : [
    config?.slotKey, config?.roleLabel, actor.botRole,
    ...config?.builtinSkillIds ?? [], ...config?.customSkills?.map(s => s.name) ?? [],
  ].filter((s): s is string => !!s))]
}

// Registry is derived from the active roster so disabling a bot takes effect
// on the next call. Slot responsibilities remain part of the plan.
export function candidates(actors: TeamActor[], step: Step) {
  return actors.filter(a => a.enabled && (step.slot !== 'review' || a.kind === 'human') &&
    (!step.capability || abilities(a).includes(step.capability)))
}

export function validateApproval(step: Step, history: Step[] = []) {
  const id = step.approverId
  if (!id) return
  if ([step, ...history].some(s => s.id === step.id &&
    (s.actorId === id || Object.values(s.targetActors ?? {}).includes(id))))
    throw Error('审批人与本节点执行人必须独立')
}

export function validateSeparation(steps: Step[]) {
  for (const step of steps) validateApproval(step)
  for (const [left, right] of [['clarifier', 'spec_reviewer'], ['coder', 'tester']]) {
    const first = steps.filter(s => s.slot === left).flatMap(s => [s.actorId, s.approverId, ...Object.values(s.targetActors ?? {})]).filter(Boolean)
    if (steps.some(s => s.slot === right && [s.actorId, s.approverId].some(id => id && first.includes(id))))
      throw Error('主持与评审、研发与测试必须分别由独立成员承担')
  }
}
