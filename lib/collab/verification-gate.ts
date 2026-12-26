import type { Requirement } from '../mygo'
import { latest, needsRetest, publish, reportInputsChanged, sourceChanged } from './documents'
import { completeEvidence } from './manual-evidence'
import { message, pause, refreshBaseline } from './relay'
import type { CollabSession as Session, CollabView } from './types'
import type { VerificationBlock } from './verification-block'

export function blockVerification(s: Session, req: Requirement, error: VerificationBlock, member: number): Session {
  const stage = s.stages[s.stageIndex]
  if (stage.slot !== 'tester') throw error
  const reviewer = s.stages.slice(s.stageIndex + 1).find(st => st.slot === 'review')
  const owner = reviewer?.actorId || req.productActorId || member
  const failed = error.status === 'failed'
  const report = publish(s, req, stage.actorId, 'report', {
    summary: error.message, unverifiedItems: [error.message], defects: failed ? [error.message] : [],
    environment: '本机独立验证', evidence: [error.message],
  })
  if (failed) report.retestRequired = true
  const next = message({ ...s, docs: [...s.docs, report] }, stage.actorId, 'failed', error.message, { docId: report.id })
  const reason = failed ? '独立验证失败，请修复后重新验证。' : '自动验证未完成，请补充人工核验依据，或重新运行验证。'
  const blocked = pause(next, stage.actorId, owner, 'question', reason)
  blocked.gate!.verification = error.status
  return blocked
}

export function verificationReply(s: Session, req: Requirement, me: number, text: string,
  action: Parameters<CollabView['send']>[1]): Session {
  const gate = s.gate
  if (!gate?.verification || gate.ownerActorId !== me || s.stages[s.stageIndex].slot !== 'tester')
    throw Error('请由当前责任人处理验证结果')
  let index = s.stageIndex
  const value = text.trim()
  if ((action === 'retry' || action === 'returnCode') && sourceChanged(s, req))
    return refreshBaseline(s, me, action === 'returnCode' ? value : '')
  const rebuild = action === 'retry' && req.projects.length > 0 && reportInputsChanged(s, req) &&
    s.stages.slice(0, s.stageIndex).some(st => st.slot === 'coder')
  if (action === 'returnCode' || rebuild) {
    index = s.stages.findLastIndex((st, i) => i < s.stageIndex && st.slot === 'coder')
    if (index < 0) throw Error('缺少研发节点')
  } else if (action === 'manualEvidence') {
    if (gate.verification !== 'manual' || !completeEvidence(value, req.projects.length) || needsRetest(s, req) || !latest(s, 'report'))
      throw Error('请核对最新报告并补充人工核验依据')
    if (!s.stages.slice(index + 1).some(st => st.slot === 'review')) throw Error('缺少人工验收节点')
    index++
  } else if (action !== 'retry') {
    if (!value || action) throw Error('请使用验证卡片处理本次核验')
    return message(s, me, 'human', value)
  }
  const note = rebuild ? '验收依据已变化，请按最新版本重新交付并验证。'
    : action === 'manualEvidence' ? '人工核验依据（未计入自动实测）\n' + value : value || '重新运行验证'
  const retestBasis = rebuild && gate.verification === 'manual' ? latest(s, 'report')?.id : undefined
  const next = message(s, me, 'human', note, index < s.stageIndex ? { returnTo: index, retestBasis } : {})
  return { ...next, stageIndex: index, status: 'running', gate: undefined }
}
