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
import { cloudOrder, deliveryId, isLocalBoundDelivery, products, targetOf } from '../orchestration/delivery'
import { canEditWorkflow } from '../orchestration/providers'
import { workflowEnvironment } from '../../components/workspace/requirement/use-workflow-record'
import { watchExecutionInputs } from '../../components/workspace/requirement/workflow-execution-watch'
import type { CollabSession } from './types'
import { checkDeliveryLease } from './ledger-cloud'
import { isCurrentProduct, prepareRun } from './delivery-run'
import { editContext } from './edit-context'
import { recordCheck, requireManualChecks } from './verification-block'

type DeliveryRequest = Omit<AgentRequest, 'prompt'>

function eventContext(request: DeliveryRequest) {
  return {
    sessionId: request.sessionId, actorId: request.actorId, stage: request.stage, thinking: request.thinking,
    eventRunId: request.runId, eventSpaceKey: request.spaceKey,
  }
}

async function edit(run: Run, target: Delivery, control: JobControl, scope: string, request: DeliveryRequest,
  input: ReturnType<typeof prepareRun>['input'], session: CollabSession, req: Requirement) {
  const binding = cloudOrder(run, { cloudTeamId: run.plan.teamId, gitScope: scope, control }, target)
  const { model, draft } = requestFor(run, workflowEnvironment(run.plan.requirementId))
  const provider = request.engine
  if (!canEditWorkflow(provider)) throw Error('当前执行引擎不支持云端授权改码')
  const { inputs, advice, instructions, feedback } = draft.payload
  const context = editContext(input.context, session, req, { inputs, advice, instructions, feedback,
    target: targetOf(target, true), intent: 'fresh' })
  const channel = new Channel<string>(() => {})
  try {
    const result = sanitizeCloudRunResult(await Automation.editWorkflow({ ...binding, ...eventContext(request), provider, model, context }, channel))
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
  signal?: AbortSignal, reports: string[] = []) {
  const epoch = generation()
  const { activeTeamId: team } = useTeamStore.getState()
  const scope = request.gitScope
  const stage = session.stages[session.stageIndex]
  if (!stage || !['coder', 'tester'].includes(stage.slot) || request.actorId !== String(stage.actorId) ||
    !scope || request.cloudTeamId !== team || session.requirementId !== req.id || session.id !== request.sessionId ||
    session.status !== 'running' || session.gate || !req.projects.every(d => isLocalBoundDelivery(d, true))) {
    throw Error('请核对协作会话、云端团队、当前阶段和本机仓库绑定')
  }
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
  try {
    await enqueue(storage, journal, '协作空间 · ' + request.stage, () => {}, async (commit, control) => {
      await syncCloudExecutionSession(scope, team, epoch)
      await commit({ run })
      for (const [index, target] of req.projects.entries()) {
        control.signal.throwIfAborted()
        ensureCurrent(epoch)
        await checkDeliveryLease(session)
        const existing = products(run).get(deliveryId(target, true))
        if (mode === 'coder' && existing && isCurrentProduct(run, deliveryId(target, true), prepared.input.hash)) {
          evidence.push(sanitizeHumanText([target.projectName, existing.result.baseCommit, existing.result.summary].join(' · ')))
          continue
        }
        const result = mode === 'coder' ? await edit(run, target, control, scope, request, prepared.input, session, req)
          : await verify(run, target, control, scope, request)
        control.signal.throwIfAborted()
        await checkDeliveryLease(session)
        if (result.action.kind === 'verify' && result.action.check.status === 'manual') {
          const { artifact } = result.action.check
          const failed = existing?.check?.status === 'failed' ||
            run.log.some(entry => entry.kind === 'verify' && entry.check?.artifact === artifact && entry.check.status === 'failed')
          if (failed) recordCheck('failed', sanitizeHumanText(target.projectName), req.projects.length - index - 1, manual)
        }
        run = advance(run, workflowEnvironment(req.id), result.action)
        if (result.action.kind === 'edit') run.log.at(-1)!.collabInputHash = prepared.input.hash
        await commit({ run })
        if (result.action.kind === 'verify') {
          recordCheck(result.action.check.status, sanitizeHumanText(target.projectName), req.projects.length - index - 1, manual)
          if (result.action.check.status === 'passed') reports.push(result.action.check.report)
        }
        evidence.push(result.text)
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
  return evidence
}
