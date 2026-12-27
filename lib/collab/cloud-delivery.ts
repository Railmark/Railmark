import { Channel } from 'mygo-runtime'
import type { Delivery, Requirement } from '../mygo'
import { Automation, type AgentRequest } from '../mygo-automation'
import { createCloudWorkflowBackend, sanitizeCloudRunResult, sanitizeCloudVerification } from '../cloud/workflow-record-repository'
import { generation, ensureCurrent, scopeKey, subscribeScope } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { syncCloudExecutionSession } from '../cloud/workflow-auth'
import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import { openJournal } from '../orchestration/journal'
import { enqueue, type JobControl } from '../orchestration/queue'
import { advance, requestFor, type Run } from '../orchestration/run'
import { assignedRun, cloudOrder, deliveryId, isLocalBoundDelivery, products, targetOf } from '../orchestration/delivery'
import { deliveryActors } from './delivery-actors'
import { checkEvidence } from './delivery-evidence'
import { canEditWorkflow } from '../orchestration/providers'
import { workflowEnvironment } from '../../components/workspace/requirement/use-workflow-record'
import { watchExecutionInputs } from '../../components/workspace/requirement/workflow-execution-watch'
import type { CollabSession } from './types'
import { checkDeliveryLease } from './ledger-cloud'
import { isCurrentProduct, prepareRun } from './delivery-run'
import { editContext } from './edit-context'
import { recordCheck, requireManualChecks } from './verification-block'
import { addCheck, codeReview, reviewTarget, type DeliveryContext } from './delivery-records'
import { repairInputs } from './delivery-tasks'

type DeliveryRequest = Omit<AgentRequest, 'prompt'>

function eventContext(request: DeliveryRequest) {
  return {
    sessionId: request.sessionId, actorId: request.actorId, stage: request.stage, thinking: request.thinking,
    localLimit: request.localLimit,
    eventRunId: request.runId, eventSpaceKey: request.spaceKey, eventStageId: request.stageId,
  }
}

async function edit(run: Run, target: Delivery, control: JobControl, scope: string, request: DeliveryRequest,
  input: ReturnType<typeof prepareRun>['input'], session: CollabSession, req: Requirement) {
  const binding = cloudOrder(run, { cloudTeamId: run.plan.teamId, gitScope: scope, control }, target)
  const { model, draft } = requestFor(assignedRun(run, target), workflowEnvironment(run.plan.requirementId))
  const provider = request.engine
  if (!canEditWorkflow(provider)) throw Error('当前执行引擎不支持云端授权代码变更')
  const { inputs, advice, instructions, feedback } = draft.payload
  const context = editContext(input.context, session, req, { inputs, advice, instructions, feedback,
    target: targetOf(target, true), intent: 'fresh' })
  const channel = new Channel<string>(() => {})
  try {
    const result = sanitizeCloudRunResult(await Automation.editWorkflow({ ...binding, ...eventContext(request),
      provider, model, context, eventActorId: String(session.stages[session.stageIndex].actorId),
      allowExisting: !!session.workflowSnapshot }, channel))
    const text = sanitizeHumanText([target.projectName, target.branch, result.baseCommit, result.summary].join(' · '))
    return { text, action: { kind: 'edit' as const, product: { target: targetOf(target, true), result }, text } }
  } finally {
    channel.close()
  }
}

async function verify(run: Run, target: Delivery, control: JobControl, scope: string, request: DeliveryRequest) {
  const product = products(run).get(deliveryId(target, true))
  if (!product) throw Error('缺少已授权的研发交付副本')
  const binding = cloudOrder(run, { cloudTeamId: run.plan.teamId, gitScope: scope, control }, target, product.result.artifact)
  const check = sanitizeCloudVerification(await Automation.verifyWorkflow({ ...binding, ...eventContext(request) }, true))
  const text = sanitizeHumanText([target.projectName, check.status, check.report].join(' · '))
  return { text, action: { kind: 'verify' as const, check, text } }
}

export async function cloudDelivery(session: CollabSession, req: Requirement, request: DeliveryRequest,
  signal?: AbortSignal, reports: string[] = [], ctx?: DeliveryContext) {
  const epoch = generation()
  const { activeTeamId: team, actors } = useTeamStore.getState()
  const scope = request.gitScope
  const stage = session.stages[session.stageIndex]
  const review = stage && codeReview(session)
  if (!stage || (!review && !['coder', 'tester'].includes(stage.slot)) || request.actorId !== String(stage.actorId) ||
    !scope || request.cloudTeamId !== team || session.requirementId !== req.id || session.id !== request.sessionId ||
    session.status !== 'running' || session.gate || !req.projects.every(d => isLocalBoundDelivery(d, true))) {
    throw Error('请核对协作会话、云端团队、当前阶段和本机仓库绑定')
  }
  const requests = deliveryActors(session, req.projects, request, actors)
  const key = 'req:' + req.id
  const storage = 'railmark.workflow.v1:' + scopeKey() + ':' + key
  const journal = await openJournal(localStorage, storage, createCloudWorkflowBackend(team, key, epoch, { targets: req.projects }))
  const before = journal.current()
  const legacy = journal.readOnly && !!journal.canRestart && !before.run?.runId
  if (journal.readOnly && !legacy) throw Error(journal.notice || '编排记录为只读，无法执行')
  await checkDeliveryLease(session)
  const prepared = prepareRun(session, req, before.run, legacy)
  let run = prepared.run
  if (prepared.fresh) {
    signal?.throwIfAborted()
    if (!window.confirm('当前需求已有编排记录。是否保留历史，按签署版本 v' + prepared.signoffRevision +
      ' 和当前协作重新开始？旧交付副本和验证回执将失效，未提交的草稿将清除。')) {
      throw Error('已取消重新开始编排')
    }
    const leaseToken = await checkDeliveryLease(session)
    signal?.throwIfAborted()
    ensureCurrent(epoch)
    const clean = { policy: {}, run: prepared.fresh }
    if (legacy) await journal.save(before, clean)
    else if (before.run) {
      await journal.save(before, { ...clean, previous: [...before.previous ?? [], before.run] }, '', {
        collabRestart: { sessionRevision: session.revision, signoffRevision: prepared.signoffRevision, leaseToken },
      })
    }
  }
  const controller = new AbortController()
  const unsubscribe = subscribeScope(() => controller.abort(Error('团队已切换')))
  const stopWatching = watchExecutionInputs(run, controller)
  const evidence: string[] = []
  const manual: string[] = []
  const mode = stage.slot
  const repair = mode === 'coder' && repairInputs(session, req, session.stageIndex)
  try {
    await enqueue(storage, journal, '协作空间 · ' + request.stage, () => {}, async (commit, control) => {
      await syncCloudExecutionSession(scope, team, epoch)
      await commit({ run })
      const measure = async (index: number, target: Delivery) => {
        const product = products(run).get(deliveryId(target, true))
        if (!product) throw Error('缺少当前交付副本')
        const binding = cloudOrder(run, { cloudTeamId: run.plan.teamId, gitScope: scope, control }, target, product.result.artifact)
        const check = sanitizeCloudVerification(await Automation.verifyWorkflow({ ...binding, review, selfTest: !review,
          localLimit: request.localLimit }, !review))
        addCheck(ctx, session, req, index, binding.revision, product.result, check)
        if (review) reviewTarget(ctx!, binding, check)
        else evidence.push(checkEvidence(sanitizeHumanText(target.projectName), check, true))
      }
      for (const [index, target] of req.projects.entries()) {
        control.signal.throwIfAborted()
        ensureCurrent(epoch)
        await checkDeliveryLease(session)
        const existing = products(run).get(deliveryId(target, true))
        if (review) {
          await measure(index, target)
          continue
        }
        const reuse = repair && !repair.scope.targets.includes(index + 1) && isCurrentProduct(run, deliveryId(target, true), repair.hash)
        if (mode === 'coder' && existing && (reuse || isCurrentProduct(run, deliveryId(target, true), prepared.input.hash))) {
          evidence.push(sanitizeHumanText([target.projectName, existing.result.baseCommit, existing.result.summary].join(' · ')))
          if (ctx && session.workflowSnapshot) await measure(index, target)
          if (reuse) {
            run = advance(run, workflowEnvironment(req.id), { kind: 'edit', product: existing, text: '沿用已复核的交付副本' })
            run.log.at(-1)!.collabInputHash = prepared.input.hash
            await commit({ run })
          }
          continue
        }
        const result = mode === 'coder' ? await edit(run, target, control, scope, requests[index], prepared.input, session, req)
          : await verify(run, target, control, scope, request)
        control.signal.throwIfAborted()
        await checkDeliveryLease(session)
        if (result.action.kind === 'verify' && result.action.check.status === 'manual') {
          const { artifact } = result.action.check
          const failed = existing?.check?.status === 'failed' ||
            session.messages.findLast(m => m.stageIndex === session.stages.findIndex(st => st.slot === 'coder') &&
              m.type === 'summary')?.delivery?.checks.some(c => c.artifact === artifact && c.status === 'failed') ||
            run.log.some(entry => entry.kind === 'verify' && entry.check?.artifact === artifact && entry.check.status === 'failed')
          if (failed) recordCheck('failed', sanitizeHumanText(target.projectName), req.projects.length - index - 1, manual)
        }
        run = advance(run, workflowEnvironment(req.id), result.action)
        if (result.action.kind === 'edit') run.log.at(-1)!.collabInputHash = prepared.input.hash
        await commit({ run })
        if (result.action.kind === 'edit' && ctx && session.workflowSnapshot) await measure(index, target)
        if (result.action.kind === 'verify') {
          if (existing) addCheck(ctx, session, req, index, run.revision!, existing.result, result.action.check)
          recordCheck(result.action.check.status, sanitizeHumanText(target.projectName), req.projects.length - index - 1, manual)
          if (result.action.check.status === 'passed') reports.push(result.action.check.report)
        }
        evidence.push(session.workflowSnapshot && result.action.kind === 'verify'
          ? checkEvidence(sanitizeHumanText(target.projectName), result.action.check) : result.text)
      }
      if (review) {
        if (!ctx?.review) throw Error('代码评审缺少当前执行人')
        ctx.reply = await ctx.review()
        await checkDeliveryLease(session)
      }
    }, {
      signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
      onCancel: (_, jobId) => { void Automation.cancelWorkflowJob(scope, jobId).catch(() => {}) },
    })
  } finally {
    unsubscribe()
    stopWatching()
  }
  requireManualChecks(manual)
  if (session.workflowSnapshot && mode === 'coder') evidence.push('研发交付已生成，待测试节点独立实测')
  return evidence
}
