import type { Requirement } from '../mygo'
import { useTeamStore } from '../cloud/team-store'
import { workflowEnvironment } from '../../components/workspace/requirement/use-workflow-record'
import { resolvePlan } from '../orchestration/plan'
import { advance, signature, start, type Run } from '../orchestration/run'
import { sameSignedSnapshot } from '../orchestration/signed-snapshot'
import { deliveryId, targetKey } from '../orchestration/delivery'
import { contractOf } from '../orchestration/outputs'
import { codingInputs } from './coding-inputs'
import { latest, needsRetest } from './documents'
import type { CollabSession } from './types'
import { deliveryContracts, sharedContract } from './contracts'

function stageSummary(session: CollabSession, index: number) {
  return session.messages.findLast(m => m.stageIndex === index && m.actorId === session.stages[index]?.actorId &&
    m.type === 'summary' && m.commentIndex == null)
}

function approval(session: CollabSession, req: Requirement, index: number, kind: 'shared' | 'delivery') {
  const owner = req.productActorId || session.stages.find(s => s.slot === 'freeze')?.actorId
  const summary = stageSummary(session, index)
  const message = session.messages.slice(summary ? session.messages.indexOf(summary) + 1 : 0).findLast(m =>
    m.stageIndex === index && m.type === 'human' && m.contractApproval === kind)
  if (!owner || !summary || message?.actorId !== owner) {
    throw Error(kind === 'shared' ? '请由产品确认人确认跨仓共享契约' : '请由产品确认人逐仓核对实际交付契约')
  }
  return message
}

export function isCurrentProduct(run: Run, id: string, hash: string) {
  const entry = run.log.findLast(e => e.kind === 'edit' && e.product && deliveryId(e.product.target, true) === id)
  return entry?.collabInputHash === hash
}

function checkPlan(session: CollabSession, run: Run, previous: Run | undefined, offset: number) {
  const { steps, targets } = run.plan
  if (steps.length + offset !== session.stages.length || steps.some((step, i) => {
    const actual = session.stages[i + offset]
    return actual?.slot !== step.slot || (step.slot !== 'freeze' && actual.actorId !== step.actorId)
  })) throw Error('编排角色已变更，请重新核对协作配置')
  if (previous && (previous.plan.workflow !== run.plan.workflow || previous.plan.steps.length !== steps.length ||
    previous.plan.steps.some((step, i) => step.slot !== steps[i]?.slot || step.actorId !== steps[i]?.actorId ||
      step.id !== steps[i]?.id || step.rejectTo !== steps[i]?.rejectTo || step.approverId !== steps[i]?.approverId) ||
    JSON.stringify(previous.plan.targets?.map(t => targetKey(t, true))) !== JSON.stringify(targets?.map(t => targetKey(t, true))))) {
    throw Error('编排配置已变更，请先核对交付记录并新建协作')
  }
}

export function prepareRun(session: CollabSession, req: Requirement, previous?: Run, legacy = false) {
  const team = useTeamStore.getState()
  const plan = resolvePlan({ ...team, teamId: team.activeTeamId, requirement: req, cloud: true }, {}, { workflow: session.workflowId })
  const env = workflowEnvironment(req.id)
  const steps = plan.steps
  const offset = steps[0]?.slot === 'freeze' && session.stages[0]?.slot === 'clarifier' ? 1 : 0
  const stage = session.stages[session.stageIndex]
  let run = start(plan, env.snapshot)
  const signed = signature(run, env)
  const sameSession = previous && (previous.collabSessionId ?? previous.runId) === session.id
  const restart = legacy || previous && (!sameSession || !sameSignedSnapshot(previous.snapshot, run.snapshot) ||
    (previous.revision !== undefined && previous.revision !== signed.revision))
  if (restart && stage.slot !== 'coder') throw Error('交付记录或签署版本已变化，请先退回研发重新执行')
  checkPlan(session, run, restart ? undefined : previous, offset)
  if (restart) run.collabSessionId = session.id
  else if (previous) run = previous
  else run.runId = session.id
  const fresh = restart ? run : undefined
  const coder = steps.findIndex(step => step.slot === 'coder')
  if (coder < 0 || run.cursor > coder + 1) throw Error('当前编排节点无法执行交付')
  const input = codingInputs(session, coder + offset, req)
  const multi = req.projects.length > 1
  const contract = steps.findIndex(step => step.slot === 'contract')
  const confirmation = multi ? approval(session, req, contract + offset, 'shared') : undefined
  const shared = confirmation && sharedContract(confirmation.text)
  if (stage.slot === 'coder' && run.cursor > coder) {
    const feedback = session.messages.findLast(m => m.type === 'human' && m.returnTo != null && m.returnTo <= coder + offset)
    if (!feedback || req.projects.every(t => isCurrentProduct(run, deliveryId(t, true), input.hash))) {
      throw Error('请先通过明确的退回操作发起研发返工')
    }
    run = advance(run, env, { kind: 'reject', text: feedback.text })
    if (run.cursor > coder) throw Error('编排未配置可用的研发退回路径')
  }
  // A tester → coder edge preserves the original contract. Revalidate a changed
  // contract only after an explicit return and a fresh, product-owned approval.
  if (stage.slot === 'coder' && confirmation && run.cursor > contract && shared !== contractOf(run)) {
    const prior = session.messages.slice(0, session.messages.indexOf(confirmation))
    const returned = prior.findLastIndex(m => m.type === 'human' && m.returnTo != null && m.returnTo <= contract + offset)
    const summary = stageSummary(session, contract + offset)
    if (returned < 0 || !summary || prior.indexOf(summary) <= returned ||
        req.projects.some(t => isCurrentProduct(run, deliveryId(t, true), input.hash))) {
      throw Error('共享契约已变更，请按编排退回契约节点重新确认')
    }
    run = { ...run, cursor: contract }
  }
  while (run.cursor < coder) {
    const step = steps[run.cursor]
    if (step.slot === 'freeze') {
      run = advance(run, env, { kind: 'freeze' })
      continue
    }
    const summary = stageSummary(session, run.cursor + offset)
    if (!summary) throw Error('请先完成「' + step.label + '」并记录阶段结论')
    const actor = team.actors.find(a => a.id === step.actorId)
    if (step.approverId || actor?.kind === 'human') throw Error('请先由指定审批人确认上游产物')
    if (step.slot === 'contract' && shared) {
      run = advance(run, env, { kind: 'pass', text: shared, origin: 'human' })
    } else {
      const action = actor?.triggerMode === 'auto' ? 'proposal' : 'pass'
      run = advance(run, env, { kind: action, text: summary.text })
    }
  }
  if (shared && shared !== contractOf(run)) throw Error('共享契约已变更，请按编排退回契约节点重新确认')
  if (stage.slot === 'tester') {
    const summary = stageSummary(session, coder + offset)
    if (!summary || req.projects.some(t => !isCurrentProduct(run, deliveryId(t, true), input.hash))) {
      throw Error('研发交付副本缺失或与当前协作内容不一致，请先重新执行研发')
    }
    const contracts = shared ? deliveryContracts(req, shared, approval(session, req, coder + offset, 'delivery').text) : undefined
    const returned = session.messages.findLast(m => m.returnTo != null && m.returnTo <= coder + offset)
    const report = latest(session, 'report')
    const retest = report && returned?.retestBasis === report.id && needsRetest(session, req)
    if (run.cursor === coder) run = advance(run, env, { kind: 'pass', text: summary.text, contracts,
      collabRetestHash: retest ? input.hash : undefined })
    else if (contracts && req.projects.some(t => {
      const id = deliveryId(t, true)
      return contracts[id] !== run.log.findLast(e => e.kind === 'pass' && e.step.slot === 'coder')?.contracts?.[id]
    })) throw Error('实际契约已变更，请重新执行研发')
  }
  const current = run.plan.steps[run.cursor]
  if (current?.slot !== stage.slot || current.actorId !== stage.actorId || !run.revision || current.approverId) {
    throw Error('当前编排节点、审批人或签署版本未通过交付授权')
  }
  return { run, input, fresh, signoffRevision: signed.revision }
}
