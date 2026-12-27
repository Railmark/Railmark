import type { TeamActor } from '../cloud/types'
import type { CollabSession, CollabMessage } from './types'
import type { Outcome } from './documents'

export type Advice = { kind: 'ask', targetId: string } | { kind: 'reply', requestId: string }

export function adviceTargets(s: CollabSession) {
  const stage = s.stages[s.stageIndex]
  if (!s.workflowSnapshot || stage.wave || ['coder', 'tester'].includes(stage.slot) || !stage.nodePolicy?.consultTargets?.length ||
      s.messages.some(m => m.stageIndex === s.stageIndex && m.advice?.kind === 'ask')) return []
  return s.stages.filter(st => st.actorId !== stage.actorId && stage.nodePolicy!.consultTargets!.includes(st.id!))
    .map(st => ({ id: st.id!, title: st.title, actorId: st.actorId }))
}

export function requestAdvice(s: CollabSession, ask: NonNullable<Outcome['advice']>, actors: TeamActor[], owner: number) {
  const stage = s.stages[s.stageIndex]
  const target = adviceTargets(s).find(st => st.id === ask.targetId)
  const bot = actors.find(a => a.id === stage.actorId && a.enabled && a.kind === 'bot')
  const actor = actors.find(a => a.id === target?.actorId && a.enabled && a.teamId === bot?.teamId)
  if (!bot || !actor || !target || !ask.question.trim() || ask.question.length > 2000 ||
      (actor.kind === 'human' && s.workflowSnapshot?.cloud && !actor.userId)) throw Error('主动咨询请求无效')
  const question: CollabMessage = {
    id: crypto.randomUUID(), actorId: stage.actorId, stageIndex: s.stageIndex, text: ask.question,
    advice: { kind: 'ask', targetId: target.id }, type: 'question', createdAt: new Date().toISOString(),
  }
  const gate = { id: question.id, ownerActorId: actor.kind === 'human' ? actor.id : owner,
    kind: 'question' as const, reason: question.text }
  return { actor, question, session: { ...s, messages: [...s.messages, question], status: 'blocked' as const, gate } }
}

export function pendingAdvice(s: CollabSession) {
  const request = s.messages.find(m => m.id === s.gate?.id)
  if (request?.advice?.kind !== 'ask') return
  const { targetId } = request.advice
  const index = s.stages.findIndex(st => st.id === targetId)
  if (index < 0) throw Error('咨询对象已变更，请重新选择')
  return { request, index, actorId: s.stages[index].actorId }
}

export function answerAdvice(s: CollabSession, actor: TeamActor, text: string): CollabSession {
  const pending = pendingAdvice(s)
  if (!pending || pending.actorId !== actor.id || !actor.enabled || !text.trim() || text.length > 8000 ||
      (actor.kind === 'human' && s.gate?.ownerActorId !== actor.id)) throw Error('主动咨询请求无效')
  const entry: CollabMessage = {
    id: crypto.randomUUID(), actorId: actor.id, stageIndex: pending.index, type: actor.kind === 'human' ? 'human' : 'summary',
    text: text.trim(), createdAt: new Date().toISOString(), advice: { kind: 'reply', requestId: pending.request.id },
    ...(actor.kind === 'bot' && { unverifiedItems: [] }),
  }
  return { ...s, messages: [...s.messages, entry], gate: undefined, status: 'running' }
}

export function adviceInputs(s: CollabSession) {
  return s.messages.filter(m => m.stageIndex === s.stageIndex && m.advice?.kind === 'ask')
    .map(question => ({ question: question.text, answer: s.messages.find(m =>
      m.advice?.kind === 'reply' && m.advice.requestId === question.id)?.text }))
}
