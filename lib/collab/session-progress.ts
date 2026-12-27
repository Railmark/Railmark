import { activeDocument, activeSummary, approvedSummary, documentOrigin, lastReturn } from './flow-inputs'
import { reportInputsChanged } from './documents'
import { reviewRecords } from './review-checks'
import type { CollabMessage, CollabSession, CollabStage } from './types'

export interface ProgressNode {
  stage: CollabStage
  index: number
  status: CollabSession['status'] | 'pending' | 'returned' | 'parallel' | 'unknown'
  anchor?: string
  output?: CollabMessage
  approval?: CollabMessage
}

export interface SessionAttention {
  kind: 'decision' | 'failed'
  mine: boolean
  reason?: string
  anchor?: string
  gate?: CollabSession['gate']
}

function workflowMessage(message: CollabMessage) {
  return !message.consultationId && !message.advice && message.commentIndex == null &&
    !message.reviewAction && !message.intervention && !message.stateApplication
}

export function sessionAttention(session: CollabSession, myActorId: number): SessionAttention | undefined {
  if (session.status === 'blocked') {
    const gate = session.gate
    return {
      kind: 'decision', mine: gate?.ownerActorId === myActorId, gate, reason: gate?.reason,
      anchor: session.messages.find(message => message.id === gate?.id)?.id,
    }
  }
  if (session.status === 'failed') {
    const failure = session.messages.findLast(message => workflowMessage(message) &&
      (message.stageIndex === session.stageIndex || message.returnTo === session.stageIndex))
    const source = failure?.type === 'failed' ? failure : undefined
    return { kind: 'failed', mine: false, reason: source?.text, anchor: source?.id }
  }
}

function nodeEvidence(session: CollabSession, index: number) {
  const stage = session.stages[index]
  const summary = activeSummary(session, index)
  // Manual evidence is recorded by the reviewer after a failed verification.
  // The ledger stores this action as a human message with a distinct prefix.
  if (stage.slot === 'tester' && !summary && !stage.approverId) {
    const history = session.messages.slice(lastReturn(session, index) + 1)
    const output = history.findLast(message => message.stageIndex === index && workflowMessage(message) &&
      message.type === 'human' && message.text.startsWith('人工核验依据（未计入自动实测）\n'))
    const failure = history.findLast(message => message.stageIndex === index && workflowMessage(message) &&
      message.type === 'failed' && message.docId)
    if (output && failure && history.indexOf(failure) < history.indexOf(output)) return { output }
  }
  if (!stage.approverId && summary) return { output: summary }
  // A missing approval leaves a draft on the node without a final result.
  try {
    const { summary: output, approval } = approvedSummary(session, index)
    if (output?.type === 'human') {
      if (output.answerTo || output.approvedNodeId || output.contractApproval) return {}
      if (output.inputRevision == null && !approval) {
        const history = session.messages.slice(lastReturn(session, index) + 1, session.messages.indexOf(output))
          .filter(message => message.stageIndex === index && workflowMessage(message))
        // A mention of another human can leave the acceptance gate open.
        // Only the reviewer’s own gate in this attempt can justify a non-adjacent confirmation.
        if (history.at(-1)?.type !== 'question') {
          const gate = history.findLast(message => message.type !== 'human')
          if (stage.slot !== 'review' || gate?.type !== 'question' || gate.actorId !== stage.actorId || gate.questions) return {}
        }
      }
    }
    return { output, approval }
  } catch {
    return { output: summary }
  }
}

function completion(session: CollabSession, nodes: ProgressNode[]) {
  const finished = nodes.filter(node => node.status === 'completed')
  const outputs = finished.flatMap(node => node.output && (!node.stage.approverId || node.approval) ? [node.output] : [])
  const approvals = finished.flatMap(node => node.approval ? [node.approval] : [])
  const documents = (['requirement', 'plan', 'report'] as const).flatMap(kind => {
    const doc = activeDocument(session, kind)
    if (!doc || (kind === 'report' && (doc.retestRequired || reportInputsChanged(session)))) return []
    const origin = documentOrigin(session, doc.id)
    const evidence = origin?.type === 'failed' && kind === 'report' && outputs.some(output =>
      output.stageIndex === origin.stageIndex && output.type === 'human' &&
      session.messages.indexOf(output) > session.messages.indexOf(origin))
    return origin && (outputs.includes(origin) || evidence) ? [doc] : []
  })
  const openFindings = reviewRecords(session).filter(record => record.status === 'open').map(record => record.finding)
  const unverifiedItems = [...new Set(outputs.flatMap(message => message.unverifiedItems ?? []))]
  const terminal = finished.at(-1)
  const result = terminal?.stage.approverId ? terminal.approval : terminal?.output
  const contract = result && session.messages.findLast(message => message.stageIndex === terminal?.index &&
    message.type === 'human' && message.contractApproval && workflowMessage(message))
  const last = contract && result && session.messages.indexOf(contract) > session.messages.indexOf(result) ? contract : result
  const finishedAt = last && Number.isFinite(Date.parse(last.createdAt)) ? last.createdAt : undefined
  return { outputs, approvals, documents, openFindings, unverifiedItems, finishedAt }
}

export function sessionProgress(session: CollabSession, myActorId: number) {
  const { stages, stageIndex, status, messages } = session
  const pending = sessionAttention(session, myActorId)
  const cursor = stages[stageIndex]
  const wave = cursor?.wave
  const nodes = stages.map((stage, index): ProgressNode => {
    if (!cursor) return { stage, index, status: 'unknown' }
    if (index < stageIndex || (index === stageIndex && status === 'completed')) {
      const { output, approval } = nodeEvidence(session, index)
      return { stage, index, status: 'completed', output, approval, anchor: approval?.id ?? output?.id }
    }
    if (status === 'completed') return { stage, index, status: 'unknown' }
    const reset = lastReturn(session, index)
    const returned = messages[reset]
    if (index === stageIndex) {
      const latest = messages.slice(reset + 1).findLast(message => workflowMessage(message) &&
        message.stageIndex === index && (message.type === 'plan' || message.type === 'summary'))
      return { stage, index, status, anchor: pending ? pending.anchor : latest?.id ?? returned?.id,
        output: status === 'blocked' ? activeSummary(session, index) : undefined }
    }
    const prior = returned && messages.slice(0, reset).some(message =>
      workflowMessage(message) && message.stageIndex === index)
    if (prior) return { stage, index, status: 'returned', anchor: returned.id }
    // A wave describes possible parallel work. The ledger only commits one
    // cursor at a time, even when the executor dispatched several calls.
    if (wave && stage.wave === wave) return { stage, index, status: 'parallel' }
    return { stage, index, status: 'pending' }
  })
  const current = status === 'completed' ? undefined : nodes[stageIndex]
  const ownerActorId = status === 'blocked' ? pending?.gate?.ownerActorId : current?.stage.actorId
  const next: ProgressNode[] = []
  if (current) {
    let index = stageIndex + 1
    while (wave && stages[index]?.wave === wave) index++
    const nextWave = stages[index]?.wave
    if (stages[index]) next.push(nodes[index++])
    while (nextWave && stages[index]?.wave === nextWave) next.push(nodes[index++])
  }
  const returns = messages.flatMap(message => {
    if (message.returnTo == null || !nodes[message.returnTo]) return []
    const from = message.stageIndex == null ? undefined : nodes[message.stageIndex]
    return [{ from, to: nodes[message.returnTo], message }]
  })
  return { current, ownerActorId, pending, nodes, next, returns,
    completion: status === 'completed' ? completion(session, nodes) : undefined }
}
