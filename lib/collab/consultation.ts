import type { TeamActor } from '../cloud/types'
import { pendingAdvice } from './bot-advice'
import { pendingInstructions } from './turn-queue'
import { message } from './relay'
import { mentionedActors } from './recipients'
import { samePart, type ConsultItem } from './guest-consult'
import { consultationReference } from './consultation-reference'
import type { CollabMessage, CollabSession, ConsultTarget } from './types'

export type Consultation = { text: string, referenceId?: string, resumeId?: string, stageId?: string, target?: ConsultTarget }

export { flowParticipant } from './participants'

export function forwardingStage(s: CollabSession, ref: CollabMessage, actors: TeamActor[]) {
  const source = s.stages[ref.stageIndex!]
  const available = (id: number) => id !== ref.actorId && actors.some(a => a.id === id && a.enabled && a.kind === 'bot')
  if (s.workflowSnapshot && source?.id) {
    const consumer = s.stages.findIndex(stage => stage.inputs?.includes(source.id!) && available(stage.actorId))
    if (consumer >= 0) return consumer
    const producer = s.stages.findLastIndex(stage => stage.id && source.inputs?.includes(stage.id) && available(stage.actorId))
    if (producer >= 0) return producer
  }
  return s.stages.findIndex(stage => stage.slot === 'clarifier' && available(stage.actorId))
}

export function isConsultationCancellation(m: CollabMessage) {
  if (!m.consultationId || m.type !== 'failed') return false
  // Older clients also marked a forced stop after lease loss as canceled.
  return m.text === '已取消协作执行' || (m.canceled === true && !/\[(LEASE_EXPIRED|LEASE_HELD|CAS_CONFLICT)\]/.test(m.text))
}

export function isConsultationCanceled(s: CollabSession, message: CollabMessage) {
  return !!message.consultationId && s.messages.some(m =>
    m.consultationId === message.consultationId && isConsultationCancellation(m))
}

export function remaining(s: CollabSession, opening: CollabMessage) {
  if (opening.type !== 'human' || opening.id !== opening.consultationId || !opening.recipients || isConsultationCanceled(s, opening)) return []
  const done = new Set(s.messages.filter(m => m.consultationId === opening.id && m.type === 'summary').map(m => m.stageIndex))
  return opening.recipients.filter(i => !done.has(i))
}

// A facilitator check may interrupt a batch. Resume the newest unfinished
// consultation first, but never cross a new workflow decision or document edit.
export function pendingConsultation(s: CollabSession, me?: number) {
  const completed = new Map<string, Set<number>>()
  const canceled = new Set<string>()
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i]
    if (!m.consultationId) break
    if (isConsultationCancellation(m)) canceled.add(m.consultationId)
    if (canceled.has(m.consultationId)) continue
    const done = completed.get(m.consultationId) ?? new Set<number>()
    if (m.type === 'summary' && m.stageIndex != null) {
      done.add(m.stageIndex)
      completed.set(m.consultationId, done)
    }
    if (m.type === 'human' && m.id === m.consultationId && (me == null || m.actorId === me) &&
        m.recipients?.some(index => !done.has(index))) return m
  }
}

function matchesOpening(s: CollabSession, opening: CollabMessage, target: ConsultTarget, referenceId?: string, stageId?: string) {
  if (opening.id !== target.openingId || opening.consultationId !== opening.id || opening.type !== 'human' ||
    opening.referenceId !== referenceId || opening.recipients?.length !== 1) return false
  const stage = s.stages[opening.recipients[0]]
  return stage?.actorId === target.actorId && (!stageId || stage.id === stageId)
}

export function nodeConsultationStatus(s: CollabSession, me: number, item: ConsultItem) {
  if (item.guest || !item.id || (item.state !== 'queued' && item.openingId !== item.id)) return 'stale'
  const opening = s.messages.find(m => m.id === item.id)
  if (!opening) return s.messages.some(m => m.consultationId === item.id) ? 'stale' : 'send'
  const target = { openingId: item.id, actorId: item.actorId, part: item.part }
  if (opening.actorId !== me || !matchesOpening(s, opening, target, item.referenceId, item.stageId)) return 'stale'
  try {
    const { request, reference, part } = consultationReference(s, opening)
    if (!samePart(part, item.part) || (part && (request !== '@' + item.name + ' ' + item.question ||
      reference?.text !== item.quote))) return 'stale'
  } catch {
    return 'stale'
  }
  if (isConsultationCanceled(s, opening)) return 'canceled'
  if (!remaining(s, opening).length) return 'answered'
  return item.openingId === item.id && pendingConsultation(s, me)?.id === item.id ? 'resume' : 'stale'
}

export function startConsultation(s: CollabSession, me: number, actors: TeamActor[], request: Consultation) {
  if (s.messages.at(-1)?.type === 'plan' && !s.messages.at(-1)?.consultationId ||
    pendingAdvice(s) || pendingInstructions(s) || s.status === 'completed' || (s.gate && s.gate.ownerActorId !== me)) throw Error('当前无法发起咨询')
  const { target } = request
  if (request.resumeId) {
    const opening = pendingConsultation(s, me)
    if (opening?.id !== request.resumeId || opening.actorId !== me ||
      (target && !matchesOpening(s, opening, target, request.referenceId, request.stageId)))
      throw Error('咨询已更新，请核对最新消息')
    const { part } = consultationReference(s, opening)
    if (target && !samePart(part, target.part)) throw Error('咨询已更新，请核对最新消息')
    return { session: s, opening }
  }
  if (target && (!target.openingId.trim() || s.messages.some(m => m.id === target.openingId || m.consultationId === target.openingId)))
    throw Error('咨询已更新，请核对最新消息')
  const ref = request.referenceId && s.messages.find(m => m.id === request.referenceId && m.type === 'summary')
  const forward = !target && ref && !request.text.trim() ? ref : undefined
  const explicit = request.stageId && s.stages.findIndex(st => st.id === request.stageId)
  if (explicit === -1) throw Error('咨询对象已变更，请重新选择')
  const recipient = typeof explicit === 'number' ? explicit : forward ? forwardingStage(s, forward, actors) : -1
  if (request.referenceId && (!ref || (forward && recipient < 0)))
    throw Error('当前编排没有可核对这条意见的 Bot')
  const text = forward ? '请「' + s.stages[recipient].title + '」核对这条意见。'
    : target?.part ? request.text : request.text.trim()
  if (!text.trim()) throw Error('请输入咨询内容')
  const { part } = consultationReference(s, { text, referenceId: request.referenceId })
  if (!samePart(part, target?.part)) throw Error('咨询已更新，请核对最新消息')
  if (part && text.length > 8000) throw Error('请输入 1 至 8000 字的消息')
  // In a single-recipient consultation, @mentions in quotations or files are content.
  const actorIds = forward ? [] : target ? [target.actorId] : mentionedActors(text, actors).map(actor => actor.id)
  if (request.stageId && !forward && (actorIds.length !== 1 || actorIds[0] !== s.stages[recipient]?.actorId))
    throw Error('咨询对象已变更，请重新选择')
  const recipients = forward || request.stageId ? [recipient] : actorIds.map(actorId => {
    const prior = s.stages.findLastIndex((st, i) => i <= s.stageIndex && st.actorId === actorId)
    return prior >= 0 ? prior : s.stages.findIndex(st => st.actorId === actorId)
  })
  if (!recipients.length || recipients.some(i => !actors.some(a =>
    a.id === s.stages[i]?.actorId && a.enabled && a.kind === 'bot'))) throw Error('请只点名当前编排流中的 Bot')
  const id = target?.openingId ?? crypto.randomUUID()
  const session = message(s, me, 'human', text, { id, consultationId: id, recipients, referenceId: request.referenceId })
  return { session, opening: session.messages.at(-1)! }
}

export function consultationContext(s: CollabSession, opening: CollabMessage) {
  const { request, reference } = consultationReference(s, opening)
  const peers = s.messages.filter(m => m.consultationId === opening.id && m.type === 'summary')
  return { request, reference, peers }
}
