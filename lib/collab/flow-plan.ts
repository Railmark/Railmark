import type { TeamWorkflow } from '../cloud/types'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { deliveryId, targetKey, targetOf } from '../orchestration/delivery'
import { sha256Hex } from '../orchestration/hash'
import { resolvePlan, type Context, type Plan, type Policy } from '../orchestration/plan'
import { candidates, validateSeparation } from '../orchestration/registry'
import type { CollabSession, CollabStage, WorkflowSnapshot } from './types'
import { configureNodes } from './node-settings'
import { t } from '../i18n'

export function replayableHuman(slot: string) {
  return ['custom', 'sre', 'sql_review'].includes(slot)
}

// Each signed delivery call is made by one authenticated operator. The
// coding call replays the freeze, while verification starts after coding.
function checkDeliveryOperators(stages: CollabStage[], humans: Set<number>, coder: number, tester: number) {
  const signer = stages.find(step => step.slot === 'freeze')?.actorId
  let verifier: number | undefined
  for (const [index, node] of stages.slice(0, tester).entries()) {
    if (node.slot === 'freeze' || !humans.has(node.actorId)) continue
    if (!replayableHuman(node.slot)) throw Error(t('云端交付前的「{0}」须由 Bot 执行。', node.title))
    if (index < coder && node.actorId !== signer)
      throw Error(t('云端研发前的真人节点须由需求确认人执行，请调整「{0}」的分工。', node.title))
    if (index > coder) {
      verifier ??= node.actorId
      if (node.actorId !== verifier) throw Error(t('云端研发后到测试前的真人节点须由同一人执行，请调整「{0}」的分工。', node.title))
    }
  }
}

function targetDigest(targets: Plan['targets'], cloud: boolean) {
  return sha256Hex(JSON.stringify(targets.map(target => targetKey(target, cloud)).sort()))
}

export function compileFlow(ctx: Context, flow: TeamWorkflow, creatorActorId: number, defaults: Policy = {}, policy: Policy = {}, scope?: string) {
  const plan = resolvePlan(ctx, defaults, { ...policy, workflow: flow.id })
  const actors = ctx.actors.filter(a => a.teamId === ctx.teamId && a.enabled)
  const tester = plan.steps.findIndex(step => step.slot === 'tester')
  const coder = plan.steps.findIndex(step => step.slot === 'coder')
  const nodes: CollabStage[] = plan.steps.map(({ label, ...step }, index) => {
    const actorId = step.slot === 'freeze' ? ctx.requirement.productActorId || creatorActorId : step.actorId
    const actor = actors.find(a => a.id === actorId)
    if (!actor || (step.slot === 'freeze' && actor.kind !== 'human') ||
      (['coder', 'tester'].includes(step.slot) && actor.kind !== 'bot') ||
      Object.entries(step.targetActors ?? {}).some(([key, id]) => !actors.some(a => a.id === id && a.kind === 'bot') ||
        !plan.targets.some(target => deliveryId(target, plan.cloud) === key)))
      throw Error('请为「' + label + '」指定可用成员')
    if (coder >= 0 && index < tester && actor.kind === 'human' && step.approverId)
      throw Error('交付流程中，测试前需独立审批的节点请指定 Bot 执行。')
    return { ...step, title: label, actorId: actor.id, approverId: step.approverId || undefined }
  })
  const stages = scope ? configureNodes(nodes, actors, scope, flow.id) : nodes
  if (plan.cloud && plan.targets.length && coder >= 0)
    checkDeliveryOperators(stages, new Set(actors.filter(a => a.kind === 'human').map(a => a.id)), coder, tester)
  const effective = new Set(stages.map(stage => stage.id))
  const skippedIds = flow.nodes.filter(n => n.data.kind !== 'trigger' && !effective.has(n.id)).map(n => n.id)
  const { name, skipped, skipReasons, triggerState, onPassStates, risk, pool, cloud, targets } = plan
  const metadata = { name, skipped, skippedIds, skipReasons, triggerState, onPassStates,
    risk, pool, cloud, targetDigest: targetDigest(targets, cloud) }
  if ([name, ...skipped, ...skippedIds, ...stages.flatMap(s => [s.id!, s.title, s.capability ?? '', ...Object.keys(s.targetActors ?? {})])]
    .some(text => detectMachineLeakReason(text))) throw Error('编排配置含本机路径或敏感信息，请核对节点名称与标识')
  const version = sha256Hex(JSON.stringify([flow.id, stages, metadata]))
  const workflowSnapshot: WorkflowSnapshot = { ...metadata, version }
  return structuredClone({ stages, workflowSnapshot, creatorActorId })
}

// Rehydrate the signed delivery plan from the session, even if the canvas has
// since changed. Repository bindings are always read from the live requirement.
export function restoreFlow(session: CollabSession, ctx: Context): Plan {
  const snapshot = session.workflowSnapshot!
  const { name, skipped, skipReasons, triggerState, onPassStates, risk, pool, cloud } = snapshot
  const available = ctx.actors.filter(a => a.teamId === ctx.teamId && a.enabled)
  const steps = session.stages.map(stage => {
    if (!stage.id || !stage.inputs) throw Error('编排快照不完整')
    const { id, title, slot, actorId, approverId, inputs, wave, rejectTo, capability, targetActors } = stage
    const step = { id, label: title, slot, actorId, approverId, inputs, wave, rejectTo, capability, targetActors } as Plan['steps'][number]
    const actor = available.find(a => a.id === step.actorId)
    if (!actor || !candidates([actor], step).length || (step.slot === 'freeze' && actor.kind !== 'human') ||
        (step.slot !== 'freeze' && pool && !pool.includes(actor.id)) ||
        (step.approverId && !available.some(a => a.id === step.approverId && a.kind === 'human' && (!pool || pool.includes(a.id)))) ||
        (['coder', 'tester'].includes(step.slot) && actor.kind !== 'bot') ||
        Object.values(step.targetActors ?? {}).some(id => !candidates(available, step).some(a => a.id === id && a.kind === 'bot' && (!pool || pool.includes(id)))))
      throw Error('当前节点成员已失效，请重新核对协作配置')
    return step
  })
  const targets = steps.some(s => s.slot === 'coder') ? (ctx.requirement.projects ?? []).map(t => targetOf(t, cloud)) : []
  if (cloud !== ctx.cloud || targetDigest(targets, cloud) !== snapshot.targetDigest)
    throw Error('交付目标或分支已变化，请重新编排')
  validateSeparation(steps)
  return { teamId: ctx.teamId, requirementId: session.requirementId, workflow: session.workflowId,
    name, skipped, skipReasons, triggerState, onPassStates, risk, pool, cloud, targets, steps, explicitReturns: true }
}
