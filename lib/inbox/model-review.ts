import type { CollabMessage, CollabSession } from '../collab/types'
import type { Handoff } from '../planning/types'
import { pendingForMember, workMember, type MemberWork } from './model-pending'
import type { ReviewEvent } from './types'

// A relay may create another gate, but assigning the current stage keeps the gate ID.
// A temporary request/confirmation pair does not reassign the suspended gate.
export function gateAssignmentId(session: CollabSession) {
  const gate = session.gate
  if (!gate) return
  return session.messages.findLast(m => m.id === gate.id ||
    (m.stageIndex === session.stageIndex && m.intervention?.kind === 'assign'
      && m.intervention.targetId === gate.ownerActorId))?.id ?? gate.id
}

function gateEvent(session: CollabSession): ReviewEvent {
  const gate = session.gate!
  const assignment = gateAssignmentId(session)!
  const message = session.messages.find(m => m.id === assignment)
  return {
    id: 'gate:' + session.id + ':' + gate.id + ':' + assignment,
    kind: 'gate', requirementId: session.requirementId, sessionId: session.id,
    messageId: gate.id, status: gate.approval ? 'approval' : gate.kind,
    createdAt: message?.createdAt ?? session.updatedAt, actorId: message?.actorId,
  }
}

export function handoffHistory(data: MemberWork['data']) {
  return Map.groupBy((data.planning?.handoffs ?? []).filter(event => event.action !== 'draft'), event => event.requirementId)
}

function handoffEvent(task: ReturnType<typeof pendingForMember>['handoffs'][number], records: Handoff[]): ReviewEvent {
  // Ordinals are shared with the SQL projection. Updated timestamps and draft revisions are not identities.
  const { item, round, state } = task
  const origin = records.at(-1) ?? round
  const ordinal = records.filter(event => event.revision === round.revision).length || 1
  return {
    id: ['handoff', item.id, round.revision, state, ordinal].join(':'),
    kind: 'handoff', requirementId: item.id, revision: round.revision,
    createdAt: state === 'stale' ? item.updatedAt || origin.createdAt : origin.createdAt,
    actorId: state === 'stale' ? undefined : origin.actorId,
    status: state === 'product' || state === 'confirmed' || state === 'returned' || state === 'stale' ? state : undefined,
  }
}

// Explicit decisions are sufficient to recover local results; never treat arbitrary text or
// an automatic workflow return as a rejection. Cloud decisions are authorized at commit time.
function localResults({ actors, actorId, sessions }: MemberWork): ReviewEvent[] {
  const rows: ReviewEvent[] = []
  const roster = new Map(actors.map(actor => [actor.id, actor]))
  for (const session of sessions) {
    const messages = new Map(session.messages.map(m => [m.id, m]))
    for (const decision of session.messages) {
      if (decision.type !== 'human' || decision.actorId === actorId) continue
      let recipient: number | undefined
      let status: ReviewEvent['status'] = 'approved'
      if (decision.approvedNodeId) {
        const stage = session.stages.find(s => s.id === decision.approvedNodeId)
        const submitter = stage && roster.get(stage.actorId)
        recipient = submitter?.kind === 'bot' ? session.creatorActorId : submitter?.id
      } else if (decision.intervention?.kind === 'confirm') {
        const request = messages.get(decision.intervention.requestId)
        if (request?.intervention?.kind !== 'request') continue
        recipient = request.actorId
        if (!decision.intervention.accepted) status = 'rejected'
      }
      if (recipient !== actorId) continue
      rows.push({
        id: 'result:' + session.id + ':' + decision.id, kind: 'result', status,
        requirementId: session.requirementId, sessionId: session.id, messageId: decision.id,
        actorId: decision.actorId, createdAt: decision.createdAt,
      })
    }
  }
  return rows
}

export function deriveReviewEvents(input: MemberWork): ReviewEvent[] {
  if (!workMember(input)) return []
  const { gates, handoffs } = pendingForMember(input)
  const records = handoffHistory(input.data)
  return [
    ...gates.map(gateEvent),
    ...handoffs.map(task => handoffEvent(task, records.get(task.item.id) ?? [])),
    ...(input.cloud ? [] : localResults(input)),
  ]
}

// Submission and return may have the same timestamp. Use the same one-based
// ordinal as the persisted notification, excluding draft edits from the count.
export function handoffOrigin(target: {
  requirementId: number, revision?: number, eventOrdinal?: number, eventAt?: string,
}, records: Handoff[]) {
  const round = records.filter(h => h.requirementId === target.requirementId &&
    h.revision === target.revision && h.action !== 'draft')
  if (target.eventOrdinal === undefined) {
    if (!target.eventAt) return round.at(-1)
    const matches = round.filter(h => h.createdAt === target.eventAt)
    return matches.length === 1 ? matches[0] : undefined
  }
  const event = round[target.eventOrdinal - 1]
  return !target.eventAt || event?.createdAt === target.eventAt ? event : undefined
}

export function handoffResolution(event: ReviewEvent, records: Handoff[], origin: Handoff, me: number) {
  const next = records[records.indexOf(origin) + 1]
  if (!next) return
  const handled = next.actorId === me && ['continue', 'submit', 'return', 'confirm'].includes(next.action)
  const outcome: ReviewEvent['outcome'] = next.status === 'canceled' ? 'canceled'
    : next.action === 'transfer' ? 'transferred' : next.action === 'return' ? 'rejected'
      : next.action === 'confirm' ? 'approved' : event.status === 'product' ? 'superseded' : 'completed'
  return { outcome, handled }
}

export function gateResolution(event: ReviewEvent, session: CollabSession, origin: CollabMessage, me: number) {
  const current = session.gate && session.messages.find(m => m.id === session.gate?.id)?.intervention
  if (session.gate?.id === event.messageId && gateAssignmentId(session) === origin.id) return
  // Stop at the next independent card. Later decisions cannot complete an earlier assignment.
  let handled = false
  let brokeAtNewCard = false
  for (let i = session.messages.indexOf(origin) + 1; i < session.messages.length; i++) {
    const m = session.messages[i]
    if (m.consultationId || m.reviewAction || m.commentIndex != null || m.advice) continue
    if (m.intervention?.kind === 'confirm' && m.intervention.requestId === event.messageId)
      return { outcome: m.intervention.accepted ? 'approved' as const : 'rejected' as const, handled: m.actorId === me }
    if (m.intervention?.kind === 'assign' && m.intervention.from === me || m.actorId === me && m.transferTo)
      return { outcome: 'transferred' as const, handled: true }
    if (m.intervention) continue
    if (m.stageIndex !== origin.stageIndex || m.type === 'question') {
      brokeAtNewCard = true
      break
    }
    if (m.type !== 'human' || m.actorId !== me) continue
    if (m.approvedNodeId) return { outcome: 'approved' as const, handled: true }
    handled = true
  }
  if (current?.kind === 'request' && current.previousGate?.id === event.messageId) return
  // Guard against misclassifying an active blocked gate as completed when message/assignment IDs diverge.
  if (session.status === 'blocked' && session.gate && session.stageIndex === origin.stageIndex && !brokeAtNewCard) {
    return
  }
  if (session.status === 'completed' || (origin.stageIndex !== undefined && session.stageIndex > origin.stageIndex) || handled) {
    return { outcome: 'completed' as const, handled }
  }
  return brokeAtNewCard ? { outcome: 'superseded' as const, handled: false } : undefined
}
