import { isDesktopRuntime } from '../cloud/runtime'
import { Automation, type Payload } from '../mygo-automation'
import type { CollabSession } from './types'

// A local replay mirrors committed state only. The durable ledger owns remote decisions.
export async function mirrorMilestones(previous: CollabSession | undefined, next: CollabSession, memberId: number, space: string) {
  if (!previous || !next.runId || !isDesktopRuntime()) return
  const last = next.messages.findLast(item => item.type === 'plan')
  if (!last) return
  const runId = next.runId
  const outcome = next.messages.slice(previous.messages.length).find(m => m.type === 'summary' || m.type === 'failed')
  if (outcome) {
    const status = outcome.type === 'summary' ? 'run.completed' : outcome.canceled ? 'run.canceled' : 'run.failed'
    await Automation.finishAgentTurn(space, next.id, runId, status, outcome.type === 'failed' ? outcome.text : '')
  }
  // A gate belongs to the workflow. Never attribute a later decision to a
  // consultant's run. The durable ledger records the gate independently.
  if (last.consultationId) return
  const emit = (type: string, payload: Payload) => Automation.publishAgentMilestone({
    type, runId, actorId: String(last.actorId), sessionId: next.id, engine: '', visibility: 'cloud_milestone',
    seq: 0, timestamp: '', payload,
  })
  if (previous.gate && previous.gate.id !== next.gate?.id)
    await emit('gate.unlocked', { gateId: previous.gate.id, decidedBy: String(memberId) })
  for (const doc of next.docs.slice(previous.docs.length))
    await emit('doc.published', { docId: doc.id, docKind: doc.kind, version: doc.version, summary: doc.summary, markdown: doc.markdown })
  if (next.gate && previous.gate?.id !== next.gate.id)
    await emit('gate.locked', { gateId: next.gate.id, reason: next.gate.reason })
}
