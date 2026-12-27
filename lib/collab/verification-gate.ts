import type { Requirement } from '../mygo'
import { latest, needsRetest, publish, reportInputsChanged, sourceChanged } from './documents'
import { completeEvidence } from './manual-evidence'
import { message, pause, refreshBaseline } from './relay'
import type { CollabSession as Session, CollabView } from './types'
import type { VerificationBlock } from './verification-block'
import { baselineTarget, returnPath, stageInput } from './flow-inputs'
import { repairScope } from './delivery-tasks'

export function blockVerification(s: Session, req: Requirement, error: VerificationBlock, member: number): Session {
  const stage = s.stages[s.stageIndex]
  if (stage.slot !== 'tester') throw error
  const reviewer = s.stages.slice(s.stageIndex + 1).find(st => st.slot === 'review')
  const owner = reviewer?.actorId || req.productActorId || member
  const failed = error.status === 'failed'
  const report = publish(s, req, stage.actorId, 'report', {
    summary: error.message, unverifiedItems: [error.message], defects: failed ? [error.message] : [],
    environment: '本机独立验证', evidence: [error.message],
    delivery: error.delivery,
  })
  if (failed) report.retestRequired = true
  const next = message({ ...s, docs: [...s.docs, report] }, stage.actorId, 'failed', error.message,
    { docId: report.id, ...(error.delivery && { delivery: error.delivery }) })
  const reason = failed ? '独立验证失败，请修复后重新验证。' : '自动验证未完成，请补充人工核验依据，或重新运行验证。'
  const blocked = pause(next, stage.actorId, owner, 'question', reason)
  blocked.gate!.verification = error.status
  return blocked
}

function missingTesterOutput(s: Session, me: number, actors: CollabView['actors']) {
  const { id, actorId } = s.stages[s.stageIndex]
  if (!s.workflowSnapshot || !id || actorId === me) return false
  // Human review reads the report directly. A downstream Bot instead needs a
  // tester-authored output, which the reviewer's evidence message cannot supply.
  const consumer = s.stages.slice(s.stageIndex + 1).find(stage =>
    stage.slot !== 'review' && stage.inputs?.includes(id) &&
    actors.find(actor => actor.id === stage.actorId)?.kind !== 'human')
  if (!consumer) return false
  try {
    stageInput(s, s.stageIndex)
    return false
  } catch {
    return true
  }
}

export function verificationPreflight(s: Session, me: number, text: string, req?: Requirement,
  projectCount = req?.projects.length ?? 0, stale = false, actors: CollabView['actors'] = []) {
  const gate = s.gate
  const stage = s.stages[s.stageIndex]
  const error = !gate?.verification || gate.ownerActorId !== me || stage?.slot !== 'tester'
    ? '请由当前责任人处理验证结果' : undefined
  const baseline = sourceChanged(s, req)
  const coder = s.stages.findLastIndex((st, i) => i < s.stageIndex && st.slot === 'coder')
  const path = baseline ? baselineTarget(s) : returnPath(s, () => coder)
  const returnCode = { index: path.index, error: error ?? path.error ?? (path.index < 0 ? '缺少研发节点' : undefined) }
  const rebuild = !baseline && projectCount > 0 && coder >= 0 && reportInputsChanged(s, req)
  const retry = baseline || rebuild ? {
    index: path.index,
    error: error ?? path.error ?? (rebuild && s.stages[path.index]?.slot !== 'coder' ? '验收依据已变化，请先重新交付' : undefined),
  } : { index: s.stageIndex, error }
  const manualEvidence = { index: s.stageIndex + 1, error }
  if (!error) {
    if (stage.approverId)
      manualEvidence.error = '本节点须由指定审批人（成员 #' + stage.approverId + '）审批，请重新验证或按编排退回'
    else if (gate?.verification !== 'manual')
      manualEvidence.error = '独立验证失败，请修复后重新验证。'
    else if (!latest(s, 'report'))
      manualEvidence.error = '缺少核验报告，请重新运行验证'
    else if (stale || needsRetest(s, req))
      manualEvidence.error = '验收依据已变化，请重新测试'
    else if (!s.stages.slice(s.stageIndex + 1).some(st => st.slot === 'review'))
      manualEvidence.error = '缺少人工验收节点'
    else if (missingTesterOutput(s, me, actors))
      manualEvidence.error = '后续节点需要测试节点的产物，请重新验证'
    else if (!completeEvidence(text, projectCount))
      manualEvidence.error = '请核对最新报告并补充人工核验依据'
  }
  return { error, baseline, rebuild, returnCode, retry, manualEvidence }
}

export function verificationReply(s: Session, req: Requirement, me: number, text: string,
  action: Parameters<CollabView['send']>[1], actors: CollabView['actors'] = []): Session {
  const value = text.trim()
  const check = verificationPreflight(s, me, value, req, req.projects.length, false, actors)
  if (check.error) throw Error(check.error)
  if (action !== 'returnCode' && action !== 'manualEvidence' && action !== 'retry') {
    if (!value || action) throw Error('请使用验证卡片处理本次核验')
    return message(s, me, 'human', value)
  }
  const { index, error } = check[action]
  if (error) throw Error(error)
  if (check.baseline && action !== 'manualEvidence')
    return refreshBaseline(s, me, action === 'returnCode' ? value : '')
  const rebuild = action === 'retry' && check.rebuild
  const gate = s.gate!
  const failure = s.messages.findLast(m => m.type === 'failed' && m.stageIndex === s.stageIndex)
  const repair = failure?.delivery && action === 'returnCode' && gate.verification === 'failed' && repairScope(s, failure.delivery)
  const note = rebuild ? '验收依据已变化，请按最新版本重新交付并验证。'
    : repair ? ['返修范围', ...repair.targets.map(i => req.projects[i - 1]?.projectName), ...repair.tasks, ...repair.tags,
      '重测对应仓库及依赖项', value].filter(Boolean).join(' · ')
    : action === 'manualEvidence' ? '人工核验依据（未计入自动实测）\n' + value : value || '重新运行验证'
  const retestBasis = rebuild && gate.verification === 'manual' ? latest(s, 'report')?.id : undefined
  const targeted = repair && value === '请修复独立验证失败项' && s.stages[index].slot === 'coder'
  const next = message(s, me, 'human', note, index < s.stageIndex ? { returnTo: index, retestBasis,
    ...(targeted && { delivery: { checks: [], repairOf: failure!.id } }) } : {})
  return { ...next, stageIndex: index, status: 'running', gate: undefined }
}
