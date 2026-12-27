import { connect } from './outputs'
import { candidates, validateSeparation } from './registry'
import { deliveryId, targetOf } from './delivery'
import { graphSteps, independent } from './graph'
import { assess } from './risk'
import type { TeamActor, TeamSquad, TeamWorkflow } from '../cloud/types'
import type { Requirement } from '../mygo'
import { catalog, templates, type Slot, type Template } from './catalog'

export interface Policy {
  optionalGates?: { confirm: boolean, review: boolean }
  workflow?: Template | number
  actorIds?: number[]
  bindings?: Record<string, number>
  experts?: Slot[]
  parallel?: boolean
  capabilities?: Record<string, string>
  targetActors?: Record<string, number>
  approvals?: Record<string, number>
}

export interface Context {
  teamId: number
  cloud?: boolean
  actors: TeamActor[]
  squads: TeamSquad[]
  workflows: TeamWorkflow[]
  requirement: Pick<Requirement, 'id' | 'workflowId' | 'squadId' | 'engineerId' | 'assigneeActorId'> & Partial<Requirement>
}

export interface Step {
  id: string
  slot: Slot | 'custom' | 'freeze' | 'review'
  label: string
  actorId?: number
  rejectTo?: string
  wave?: number
  targetActors?: Record<string, number>
  approverId?: number
  inputs?: string[]
  capability?: string
}

function templateStep(slot: Exclude<Step['slot'], 'custom'>): Step {
  return { id: slot, slot, label: slot === 'freeze' ? '人工确认需求' : slot === 'review' ? '人工验收' : catalog[slot].label }
}

interface CanvasMetadata {
  skipReasons?: Record<string, string>
  triggerState?: string
  onPassStates?: Record<string, string>
}

export function previewPlan(ctx: Context, business: Policy = {}, override: Policy = {}) {
  const { teamId, requirement: req } = ctx
  const squad = ctx.squads.find(s => s.teamId === teamId && s.id === req.squadId)
  if (req.squadId && !squad) throw Error('需求小队已失效')
  const actors = ctx.actors.filter(a => a.teamId === teamId)
  const workflow = override.workflow ?? (req.workflowId || business.workflow || squad?.defaultWorkflowId ||
    ctx.workflows.find(w => w.teamId === teamId && w.isDefault && w.enabled)?.id || 'full')
  const risk = assess(req)
  let skipped: string[] = []
  let metadata: CanvasMetadata = {}
  let steps: Step[]
  let name: string
  if (typeof workflow === 'number') {
    const flow = ctx.workflows.find(w => w.teamId === teamId && w.id === workflow && w.enabled)
    if (!flow) throw Error('指定工作流已停用或不存在')
    name = flow.name
    const graph = graphSteps(flow, actors, risk)
    skipped = graph.skipped
    metadata = { skipReasons: graph.skipReasons, triggerState: graph.triggerState, onPassStates: graph.onPassStates }
    steps = graph.steps
    const index = steps.findIndex(s => !['clarifier', 'spec_reviewer'].includes(s.slot))
    if (index >= 0 && steps.slice(index).some(s => ['clarifier', 'spec_reviewer'].includes(s.slot))) throw Error('澄清与评审必须在签署前完成')
    const freeze = templateStep('freeze')
    freeze.rejectTo = steps.findLast(s => s.slot === 'clarifier')?.id
    const gates = override.optionalGates
    const readOnly = !req.projects?.length && steps.every(stage => ['custom', 'sre', 'sql_review', 'review'].includes(stage.slot))
    if (!readOnly || gates?.confirm !== false) steps.splice(index < 0 ? steps.length : index, 0, freeze)
    if (index >= 0 && steps.at(-1)?.slot !== 'review' && (!readOnly || gates?.review !== false)) {
      const review = templateStep('review')
      review.rejectTo = steps.findLast(s => s.slot === 'tester')?.id
      const last = steps.at(-1)!
      review.inputs = last.wave ? steps.filter(s => s.wave === last.wave).map(s => s.id) : [last.id]
      steps.push(review)
    }
  } else {
    name = templates[workflow].name
    const returns: Partial<Record<string, string>> = templates[workflow].returns
    steps = templates[workflow].steps.map(slot => ({ ...templateStep(slot), rejectTo: returns[slot] }))
  }
  const experts: Slot[] = [...override.experts ?? business.experts ?? []]
  if (risk.multi) experts.push('contract')
  for (const slot of new Set(experts)) {
    if (!['contract', 'sql_review', 'sre'].includes(slot) || steps.some(s => s.slot === slot)) continue
    const index = steps.findIndex(s => s.slot === 'coder')
    if (index < 0) continue
    const expert = templateStep(slot)
    if (steps[index].inputs) steps[index].inputs = [...steps[index].inputs!, expert.id]
    steps.splice(index, 0, expert)
  }
  if (new Set(steps.map(s => s.id)).size !== steps.length) throw Error('节点标识冲突')
  if (override.parallel ?? business.parallel) {
    const end = steps.findIndex(s => s.slot === 'coder')
    let from = end
    while (typeof workflow !== 'number' && from > 0 && independent.includes(steps[from - 1].slot) && !steps[from - 1].wave) from--
    if (end - from > 1) for (const step of steps.slice(from, end)) step.wave = 1000
  }
  connect(steps)
  return { teamId, requirementId: req.id, workflow, name, steps, risk, skipped, ...metadata }
}

export function resolvePlan(ctx: Context, business: Policy = {}, override: Policy = {}) {
  const plan = previewPlan(ctx, business, override)
  const { steps } = plan
  const { teamId, requirement: req } = ctx
  const squad = ctx.squads.find(s => s.teamId === teamId && s.id === req.squadId)
  const pool = override.actorIds ?? business.actorIds ?? squad?.actorIds
  const available = ctx.actors.filter(a => a.teamId === teamId && a.enabled && (!pool || pool.includes(a.id)))
  const owner = available.find(a => a.kind === 'human' && a.id === (req.engineerId || req.assigneeActorId))
    ?? available.find(a => a.kind === 'human' && a.role === 'owner')
  for (const step of steps) {
    if (step.slot === 'freeze') continue
    const binding = override.bindings?.[step.id] ?? business.bindings?.[step.id]
    step.capability = override.capabilities?.[step.id] ?? business.capabilities?.[step.id]
    step.approverId = override.approvals?.[step.id] ?? business.approvals?.[step.id]
    const options = candidates(available, step)
    if (step.approverId && !available.some(a => a.kind === 'human' && a.id === step.approverId)) throw Error('审批人不可用')
    const selected = binding ?? (step.capability ? options[0]?.id : step.actorId ?? (step.slot === 'review' ? owner?.id :
      available.find(a => a.kind === 'bot' && a.botConfig?.slotKey === step.slot)?.id))
    const registered = ctx.actors.some(a => a.teamId === teamId && a.kind === 'bot' && a.botConfig?.slotKey === step.slot)
    if (selected == null && !pool && !registered && !step.capability && step.slot !== 'review' && step.slot !== 'custom') continue
    const actor = options.find(a => a.id === selected)
    if (!actor || (step.slot === 'review' && actor.kind !== 'human')) throw Error('请为「' + step.label + '」指定可用成员')
    step.actorId = actor.id
  }
  const coder = steps.findIndex(s => s.slot === 'coder')
  const tester = steps.findIndex(s => s.slot === 'tester')
  if (coder >= 0 && (tester <= coder || steps.slice(tester).some(s => s.slot === 'coder')))
    throw Error('编码后需要独立测试节点')
  if (coder >= 0 && steps.slice(0, tester).some(s => s.slot === 'review')) throw Error('最终验收必须在独立测试之后')
  if (coder >= 0 && steps.filter(s => s.slot === 'coder').length > 1) throw Error('请在同一研发节点按仓库分工')
  const cloud = ctx.cloud ?? (req.projects?.some(p => (p.projectId ?? 0) > 0 && p.directoryId === 0) ?? false)
  const targets = coder < 0 ? [] : (req.projects ?? []).map(d => targetOf(d, cloud))
  for (const target of targets) {
    const id = deliveryId(target, cloud)
    const actorId = override.targetActors?.[id] ?? business.targetActors?.[id]
    if (!actorId) continue
    const step = steps[coder]
    if (!candidates(available, step).some(a => a.id === actorId)) throw Error(target.projectName + ' 的执行者不可用')
    step.targetActors = { ...step.targetActors, [id]: actorId }
  }
  validateSeparation(steps)
  if (targets.length > 1 && steps.filter(s => s.slot === 'contract').length !== 1)
    throw Error('多目标交付请指定唯一的共享契约节点')
  if (targets.length > 1 && !steps.slice(0, coder).some(s => s.slot === 'contract'))
    throw Error('多目标交付需要在编码前追加接口契约检查')
  return { ...plan, cloud, targets, pool, explicitReturns: true }
}

export type Plan = ReturnType<typeof resolvePlan>
