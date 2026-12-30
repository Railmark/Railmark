import type { CollabMessage, CollabSession, DocKind } from './types'
import { reviewInputs } from './review-checks'
import type { TeamActor } from '../cloud/types'

// A return invalidates the target and its consumers. Parallel siblings can
// still supply their own outputs, independently of their order in the list.
export function lastReturn(s: CollabSession, index: number) {
  if (!s.workflowSnapshot) return s.messages.findLastIndex(m => m.returnTo != null && m.returnTo <= index)
  const dependencies = new Set([s.stages[index]?.id])
  for (let i = index; i >= 0; i--) {
    const stage = s.stages[i]
    if (dependencies.has(stage.id)) for (const input of stage.inputs ?? []) dependencies.add(input)
  }
  return s.messages.findLastIndex(m => m.returnTo != null && (
    dependencies.has(s.stages[m.returnTo]?.id) || dependencies.has(s.stages[m.stageIndex!]?.id) ||
    (m.returnTo <= index && ['freeze', 'clarifier'].includes(s.stages[m.returnTo]?.slot))))
}

export function activeSummary(s: CollabSession, index: number) {
  return s.messages.slice(lastReturn(s, index) + 1).findLast(m => m.stageIndex === index && m.actorId === s.stages[index]?.actorId &&
    m.type === 'summary' && !m.consultationId && !m.advice && m.commentIndex == null)
}

// A correction can be authored by another bot. Follow its original document
// instead of treating the editor as a new producer of the upstream output.
export function documentOrigin(s: CollabSession, id: string) {
  let source = s.messages.findLast(m => m.docId === id)
  while (source?.commentIndex != null) {
    const original = s.comments[source.commentIndex]?.docId
    const prior = s.messages.slice(0, s.messages.indexOf(source))
    source = prior.findLast(m => m.docId === original)
  }
  return source
}

export function activeDocument(s: CollabSession, kind: DocKind) {
  const doc = s.docs.findLast(d => d.kind === kind)
  if (!doc || !s.workflowSnapshot) return doc
  const source = documentOrigin(s, doc.id)
  if (source?.stageIndex == null) return
  if (lastReturn(s, source.stageIndex) > s.messages.indexOf(source)) return
  return doc
}

function approvalFor(s: CollabSession, source: CollabMessage) {
  if (source.stageIndex == null) return
  const stage = s.stages[source.stageIndex]
  if (!stage?.approverId) return
  return s.messages.slice(s.messages.indexOf(source) + 1).findLast(m =>
    m.type === 'human' && m.stageIndex === source.stageIndex && m.actorId === stage.approverId &&
    m.approvedNodeId === stage.id && !m.consultationId && !m.advice && m.returnTo == null)
}

export function assertRevisionAllowed(s: CollabSession, docId: string) {
  if (!s.workflowSnapshot) return
  const source = documentOrigin(s, docId)
  if (source?.stageIndex == null) return
  if (lastReturn(s, source.stageIndex) > s.messages.indexOf(source)) return
  if (approvalFor(s, source))
    throw Error('文档已通过审批，请先按流程退回原节点再修订。')
}

export function approvedSummary(s: CollabSession, index: number) {
  const stage = s.stages[index]
  const summary = activeSummary(s, index) ?? s.messages.slice(lastReturn(s, index) + 1).findLast(m =>
    m.stageIndex === index && m.type === 'human' && m.actorId === stage.actorId &&
    !m.consultationId && !m.advice && m.returnTo == null && !m.transferTo && !m.reviewAction && !m.intervention && !m.stateApplication)
  if (!stage.approverId) return { summary }
  const approval = summary && approvalFor(s, summary)
  if (!summary || !approval) throw Error('请先由指定审批人确认上游产物')
  return { summary, approval }
}

// Reuse only completed advisory nodes. A question, a pending approval or a
// failed attempt must still go through the ordinary execution path.
export function reusableStage(s: CollabSession, index: number, actors: TeamActor[], revision?: number) {
  const stage = s.stages[index]
  if (!s.workflowSnapshot || s.gate || !stage?.id || !stage.inputs || stage.nodePolicy?.capabilities?.length ||
    !['custom', 'sre', 'sql_review'].includes(stage.slot)) return false
  const actor = actors.find(a => a.enabled && a.id === stage.actorId)
  if (!actor || (stage.approverId && !actors.some(a => a.id === stage.approverId && a.enabled && a.kind === 'human')))
    return false
  const returned = s.messages.findLastIndex(m => m.returnTo != null && m.returnTo < index && (m.stageIndex ?? -1) > index)
  if (returned < 0) return false
  const history = s.messages.slice(lastReturn(s, index) + 1, returned).filter(m =>
    m.stageIndex === index && !m.consultationId && !m.advice && m.commentIndex == null && !m.reviewAction)
  const output = history.at(stage.approverId ? -3 : -1)
  if (!output?.text.trim() || output.actorId !== stage.actorId || output.returnTo != null || output.docId ||
      (output.inputRevision != null && output.inputRevision !== revision)) return false
  if (stage.approverId) {
    const decision = history.at(-1)
    if (history.at(-2)?.type !== 'question' || decision?.type !== 'human' ||
      decision.actorId !== stage.approverId || decision.approvedNodeId !== stage.id) return false
  }
  const inputs = nodeInputs(s, index)
  if (inputs.some(input => s.messages.findIndex(m => m.id === input.messageId) >= s.messages.indexOf(output))) return false
  if (actor.kind === 'human') return output.type === 'human' && !output.transferTo &&
    history.at(stage.approverId ? -4 : -2)?.type === 'question'
  if (output.type !== 'summary') return false
  if (output.delivery?.reviewed !== undefined) return false
  if (stage.nodePolicy && !output.nodeOutput) return false
  return !output.nodeOutput || JSON.stringify(output.nodeOutput.inputs) === JSON.stringify(inputs.map(input => input.messageId))
}

export function nodeInputs(s: CollabSession, index: number) {
  const stage = s.stages[index]
  const inputs = stage.inputs ?? []
  return inputs.map(id => {
    const sourceIndex = s.stages.findIndex(st => st.id === id)
    const source = s.stages[sourceIndex]
    if (!source || sourceIndex >= index || (stage.wave && source.wave === stage.wave))
      throw Error('节点引用了不可用的上游产物 · ' + id)
    return stageInput(s, sourceIndex)
  })
}

export function stageInput(s: CollabSession, sourceIndex: number) {
  const source = s.stages[sourceIndex]
  const id = source.id!
  const { summary: output, approval } = approvedSummary(s, sourceIndex)
  const doc = output?.docId ? s.docs.findLast(d => documentOrigin(s, d.id) === output) : undefined
  if (output?.docId && !doc) throw Error('上游文档缺失 · ' + id)
  if (doc && approval && s.messages.findLastIndex(m => m.docId === doc.id) > s.messages.indexOf(approval))
    throw Error('上游文档已修订，请重新审批 · ' + id)
  const text = output?.text
  if (!text) throw Error('缺少工作流指定产物 · ' + id)
  const contract = source.slot === 'contract' && output && s.messages.slice(s.messages.indexOf(output) + 1).findLast(m =>
    m.contractApproval === 'shared' && m.stageIndex === sourceIndex && m.type === 'human')
  const reviews = source.nodePolicy?.review ? reviewInputs(s, sourceIndex) : []
  const adopted = adoptedInputs(s, sourceIndex)
  return { id, title: source.title, text, ...(reviews.length && { reviews }), document: doc ? doc.markdown : undefined, output: output?.nodeOutput?.body,
    ...(output?.delivery && { delivery: output.delivery }),
    ...(adopted.length && { adoptedInputs: adopted }),
    messageId: output?.id, documentId: doc ? doc.id : undefined,
    ...(approval && { approvalId: approval.id }), ...(contract && { contract: contract.text, contractId: contract.id }) }
}

export function nodeMessages(s: CollabSession): CollabMessage[] {
  const current = s.stageIndex
  const reset = lastReturn(s, current)
  return s.messages.slice(Math.max(reset, 0)).filter(m => !m.consultationId && !m.advice && !m.reviewAction && !m.intervention && !m.stateApplication && m.commentIndex == null &&
    (m.returnTo === current || (m.stageIndex === current && m.returnTo == null && !m.transferTo)))
}

export function adoptedInputs(s: CollabSession, index = s.stageIndex) {
  const entries = s.messages.filter(m => m.stageIndex === index && m.intervention)
  return entries.filter(m => m.intervention?.kind === 'adopt' || m.intervention?.kind === 'confirm').map(m => {
    const action = m.intervention!
    if (action.kind !== 'confirm') return m
    const request = entries.find(n => n.id === action.requestId && n.intervention?.kind === 'request')
    if (!request || request.intervention?.kind !== 'request') throw Error('确认记录缺少原问题')
    const { previousGate, ...origin } = request.intervention
    return { ...m, request: { ...origin, text: request.text, actorId: request.actorId } }
  })
}

export function baselineTarget(s: CollabSession) {
  const host = s.stages.findLastIndex((st, i) => i <= s.stageIndex && st.slot === 'clarifier')
  const index = host >= 0 ? host : s.stages.findIndex((st, i) => i <= s.stageIndex && st.slot === 'freeze')
  return { index, error: index < 0 ? '验收标准已变化，请先确认新版需求' : undefined }
}

export function returnPath(s: CollabSession, fallback: () => number) {
  const stage = s.stages[s.stageIndex]
  if (!s.workflowSnapshot) return { index: fallback() }
  const index = stage.rejectTo ? s.stages.findIndex(st => st.id === stage.rejectTo) : -1
  if (index < 0 || index >= s.stageIndex) return { index: -1, error: '当前节点未配置退回路径' }
  if (s.messages.filter(m => m.stageIndex === s.stageIndex && m.returnTo === index).length >= 3)
    return { index, error: '已达三次退回上限，请重新编排' }
  return { index }
}

export function returnIndex(s: CollabSession, fallback: () => number) {
  const path = returnPath(s, fallback)
  if (path.error) throw Error(path.error)
  return path.index
}
