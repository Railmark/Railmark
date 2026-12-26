import { sha256Hex } from '../orchestration/hash'
import type { Requirement } from '../mygo'
import { acceptanceTags, latest } from './documents'
import type { CollabSession } from './types'

export function codingInputs(session: CollabSession, coder: number, req: Requirement) {
  const decisions = session.messages.filter(m => m.type === 'human' && m.contractApproval !== 'delivery' &&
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
