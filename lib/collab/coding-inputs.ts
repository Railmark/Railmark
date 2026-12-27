import { sha256Hex } from '../orchestration/hash'
import type { Requirement } from '../mygo'
import { acceptanceTags, latest } from './documents'
import type { CollabSession } from './types'
import { activeDocument, adoptedInputs, nodeInputs, nodeMessages } from './flow-inputs'
import { fileInputs } from './interventions'

export function codingInputs(session: CollabSession, coder: number, req: Requirement) {
  if (session.workflowSnapshot) {
    const baseline = activeDocument(session, 'requirement')
    if (latest(session, 'requirement') !== baseline) throw Error('需求页已失效，请重新澄清')
    const inputs = nodeInputs(session, coder)
    const messages = nodeMessages({ ...session, stageIndex: coder }).filter(m =>
      m.type === 'human' && !m.approvedNodeId && !m.contractApproval)
    const plan = inputs.find(input => session.stages.some(s => s.id === input.id && s.slot === 'architect'))
    const context = {
      requirements: baseline?.markdown,
      plan: plan?.document,
      decisions: [...inputs.map(input => JSON.stringify(input)), ...messages.map(m => m.text),
        ...adoptedInputs({ ...session, stageIndex: coder }).map(m => JSON.stringify(m)),
        ...fileInputs({ ...session, stageIndex: coder }).map(m => JSON.stringify(m))],
    }
    const hash = sha256Hex(JSON.stringify([session.workflowSnapshot.version, baseline?.id, context, messages.map(m => m.id), acceptanceTags(session, req)]))
    return { context, hash }
  }
  const decisions = session.messages.filter(m => m.type === 'human' && !m.consultationId && !m.reviewAction && m.contractApproval !== 'delivery' &&
    (m.returnTo ?? m.stageIndex ?? Infinity) <= coder)
  const returned = session.messages.findLastIndex(m => m.returnTo != null && m.returnTo <= coder)
  const plan = session.docs.findLast(doc => {
    if (doc.kind !== 'plan') return false
    const index = session.messages.findIndex(m => m.docId === doc.id)
    const source = session.messages[index]
    return index < returned || source?.stageIndex !== coder || source.commentIndex != null
  })
  // The coder can publish a plan after editing. Its own report is not an input to that edit.
  const context = {
    requirements: latest(session, 'requirement')?.markdown,
    plan: plan?.markdown,
    decisions: decisions.map(m => m.text),
  }
  const hash = sha256Hex(JSON.stringify([context, decisions.map(m => m.id), acceptanceTags(session, req)]))
  return { context, hash }
}
