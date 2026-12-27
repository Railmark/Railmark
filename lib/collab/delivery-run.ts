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
import { restoreFlow, replayableHuman } from './flow-plan'
import { activeSummary, approvedSummary, lastReturn } from './flow-inputs'
import { t } from '../i18n'
import { codeReview } from './delivery-records'

function stageSummary(session: CollabSession, index: number) {
  if (session.workflowSnapshot) return activeSummary(session, index)
  return session.messages.findLast(m => m.stageIndex === index && m.actorId === session.stages[index]?.actorId &&
    m.type === 'summary' && !m.consultationId && m.commentIndex == null)
}

function confirmed(session: CollabSession, index: number) {
  const { summary, approval } = session.workflowSnapshot ? approvedSummary(session, index)
    : { summary: stageSummary(session, index), approval: undefined }
  return { summary, collabApproval: summary && approval ? { summaryId: summary.id, decisionId: approval.id } : undefined }
}

function humanConclusion(session: CollabSession, index: number, req: Requirement) {
  const step = session.stages[index]
  const history = session.messages.slice(lastReturn(session, index) + 1).filter(m =>
    m.stageIndex === index && !m.consultationId && m.commentIndex == null && !m.reviewAction)
  const summary = history.at(-1)
  const question = history.at(-2)
  if (!session.workflowSnapshot || !replayableHuman(step.slot) || step.approverId ||
    question?.type !== 'question' || question.actorId !== step.actorId || summary?.type !== 'human' ||
    summary.actorId !== step.actorId || !summary.text.trim() || summary.returnTo != null ||
    summary.transferTo || summary.approvedNodeId || summary.contractApproval ||
    (summary.inputRevision != null && summary.inputRevision !== req.revision))
    throw Error(t('请由「{0}」的执行人提交当前版本的节点结论。', step.title))
  return summary.text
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
    return actual?.slot !== step.slot || (step.slot !== 'freeze' && actual.actorId !== step.actorId) ||
      (!!session.workflowSnapshot && actual.id !== step.id)
  })) throw Error('编排角色已变更，请重新核对协作配置')
  if (previous && (previous.plan.workflow !== run.plan.workflow || previous.plan.steps.length !== steps.length ||
    previous.plan.steps.some((step, i) => step.slot !== steps[i]?.slot || step.actorId !== steps[i]?.actorId ||
      step.id !== steps[i]?.id || step.rejectTo !== steps[i]?.rejectTo || step.approverId !== steps[i]?.approverId ||
      step.wave !== steps[i]?.wave || step.capability !== steps[i]?.capability ||
      JSON.stringify(step.targetActors) !== JSON.stringify(steps[i]?.targetActors) ||
      JSON.stringify(step.inputs) !== JSON.stringify(steps[i]?.inputs)) ||
    JSON.stringify(previous.plan.targets?.map(t => targetKey(t, true))) !== JSON.stringify(targets?.map(t => targetKey(t, true))))) {
    throw Error('编排配置已变更，请先核对交付记录并新建协作')
  }
}

export function prepareRun(session: CollabSession, req: Requirement, previous?: Run, legacy = false) {
  const team = useTeamStore.getState()
  const ctx = { ...team, teamId: team.activeTeamId, requirement: req, cloud: true }
  const plan = session.workflowSnapshot ? restoreFlow(session, ctx) : resolvePlan(ctx, {}, { workflow: session.workflowId })
  const env = workflowEnvironment(req.id)
  const steps = plan.steps
  const offset = !session.workflowSnapshot && steps[0]?.slot === 'freeze' && session.stages[0]?.slot === 'clarifier' ? 1 : 0
  const stage = session.stages[session.stageIndex]
  let run = start(plan, env.snapshot)
  const signed = signature(run, env)
  if (session.workflowSnapshot && steps.find(s => s.slot === 'freeze')?.actorId !== signed.actorId)
    throw Error('需求确认人与签署人不一致，请重新核对')
  const sameSession = previous && (previous.collabSessionId ?? previous.runId) === session.id
  const restart = legacy || previous && (!sameSession || !sameSignedSnapshot(previous.snapshot, run.snapshot) ||
    (previous.revision !== undefined && previous.revision !== signed.revision))
  if (restart && stage.slot !== 'coder') throw Error('交付记录或签署版本已变化，请先退回研发重新执行')
  checkPlan(session, run, restart ? undefined : previous, offset)
  if (restart) run.collabSessionId = session.id
  else if (previous) run = previous
  else run.runId = session.id
  if (session.workflowSnapshot && !run.collabSessionId) run = { ...run, collabSessionId: session.id }
  const fresh = restart ? run : undefined
  const coder = steps.findIndex(step => step.slot === 'coder')
  const tester = steps.findIndex(step => step.slot === 'tester')
  if (coder < 0 || tester <= coder || run.cursor > tester || (session.workflowSnapshot && stage.slot === 'tester' && session.stageIndex !== tester))
    throw Error('当前编排节点无法执行交付')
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
  function replayNode() {
    const step = steps[run.cursor]
    const actor = team.actors.find(a => a.teamId === team.activeTeamId && a.id === step.actorId)
    if (actor?.kind === 'human' && (!env.cloud || !env.userId || env.userId !== actor.userId))
      throw Error(t('请由「{0}」的执行人 {1} 本人操作云端交付。', step.label, actor.displayName))
    if (step.slot === 'freeze') {
      run = advance(run, env, { kind: 'freeze' })
      return
    }
    if (actor?.kind === 'human') {
      const text = humanConclusion(session, run.cursor + offset, req)
      run = advance(run, env, { kind: 'pass', text, origin: 'human' })
      return
    }
    const { summary, collabApproval } = confirmed(session, run.cursor + offset)
    if (!summary) throw Error('请先完成「' + step.label + '」并记录阶段结论')
    if (step.slot === 'contract' && shared) {
      run = advance(run, env, { kind: 'pass', text: shared, origin: 'human', collabApproval })
    } else {
      const action = !step.approverId && actor?.triggerMode === 'auto' && step.slot !== 'custom' ? 'proposal' : 'pass'
      run = action === 'proposal' ? advance(run, env, { kind: 'proposal', text: summary.text })
        : advance(run, env, { kind: 'pass', text: summary.text, collabApproval })
    }
  }
  while (run.cursor < coder) replayNode()
  if (shared && shared !== contractOf(run)) throw Error('共享契约已变更，请按编排退回契约节点重新确认')
  if (stage.slot === 'tester' || codeReview(session)) {
    const { summary, collabApproval } = confirmed(session, coder + offset)
    if (!summary || req.projects.some(t => !isCurrentProduct(run, deliveryId(t, true), input.hash))) {
      throw Error('研发交付副本缺失或与当前协作内容不一致，请先重新执行研发')
    }
    const contracts = shared ? deliveryContracts(req, shared, approval(session, req, coder + offset, 'delivery').text) : undefined
    const returned = session.messages.findLast(m => m.returnTo != null && m.returnTo <= coder + offset)
    const report = latest(session, 'report')
    const retest = report && returned?.retestBasis === report.id && needsRetest(session, req)
    if (run.cursor === coder) run = advance(run, env, { kind: 'pass', text: summary.text, contracts, collabApproval,
      collabRetestHash: retest ? input.hash : undefined })
    else if (contracts && req.projects.some(t => {
      const id = deliveryId(t, true)
      return contracts[id] !== run.log.findLast(e => e.kind === 'pass' && e.step.slot === 'coder')?.contracts?.[id]
    })) throw Error('实际契约已变更，请重新执行研发')
    const destination = stage.slot === 'tester' ? tester : session.stageIndex
    while (run.cursor < destination) replayNode()
    if (session.workflowSnapshot) for (let index = 0; index < destination; index++) {
      if (!steps[index].approverId) continue
      const { collabApproval: ref } = confirmed(session, index)
      const recorded = run.log.findLast(e => e.kind === 'pass' && e.step.id === steps[index].id)
      if (!recorded || (recorded.collabApproval &&
        (recorded.collabApproval.summaryId !== ref?.summaryId || recorded.collabApproval.decisionId !== ref?.decisionId)))
        throw Error('审批记录已变更，请重新执行研发')
    }
  }
  const current = run.plan.steps[run.cursor]
  if (current?.slot !== stage.slot || current.actorId !== stage.actorId || !run.revision || (current.approverId && !session.workflowSnapshot)) {
    throw Error('当前编排节点、审批人或签署版本未通过交付授权')
  }
  return { run, input, fresh, signoffRevision: signed.revision }
}
