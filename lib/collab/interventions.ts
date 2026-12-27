import { pendingAdvice } from './bot-advice'
import { pendingInstructions } from './turn-queue'
import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import { abilities, validateSeparation } from '../orchestration/registry'
import type { Step } from '../orchestration/plan'
import { eligibleHumans, allowsHumanExecution } from './node-assignments'
import { flowParticipant } from './participants'
import { excerpt } from './attachment'
import type { Room, RoomMessage } from './room-model'
import type { CollabMessage, CollabSession } from './types'

type Source = { roomId: string, authorId: number, seq: number }
type Version = { revision: number, requirementRevision: number }
export type Intervention = Version & (
  | (Source & { kind: 'adopt' })
  | (Source & { kind: 'grant', targetId: number, name: string })
  | (Source & { kind: 'revoke', targetId: number, name: string })
  | (Source & { kind: 'request', targetId: number, quotedText: string, previousGate?: CollabSession['gate'] })
  | { kind: 'confirm', requestId: string, accepted: boolean }
  | { kind: 'assign', field: 'actorId' | 'approverId', from: number, targetId: number }
)

export type Action =
  | { kind: 'request', roomId: string, targetId: number, text: string }
  | { kind: 'adopt', roomId: string }
  | { kind: 'grant', roomId: string, text: string }
  | { kind: 'revoke', roomId: string, text: string }
  | { kind: 'assign', targetId: number, text: string }
  | { kind: 'confirm', requestId: string, accepted: boolean, text: string }

export function pendingRequest(s: CollabSession) {
  const entry = s.messages.find(m => m.id === s.gate?.id)
  return entry?.intervention?.kind === 'request' ? entry.intervention : undefined
}

export function canIntervene(s: CollabSession, me: number, room: Room) {
  if (pendingAdvice(s) || pendingInstructions(s) || !s.workflowSnapshot || !room.isMember || room.readOnly || s.status === 'completed' || pendingRequest(s)) return false
  if (!flowParticipant(s, me, room.invitedIds) || (s.gate?.ownerActorId ?? s.creatorActorId) !== me) return false
  // A saved plan without a matching outcome may still be running elsewhere.
  return s.messages.at(-1)?.type !== 'plan'
}

export function canAdopt(s: CollabSession, source: RoomMessage) {
  const gate = s.gate
  if (source.kind !== 'message' || !source.replyTo || gate?.approval || gate?.verification || gate?.contract) return false
  if (['freeze', 'review', 'contract'].includes(s.stages[s.stageIndex].slot)) return false
  return !s.messages.some(m => m.intervention?.kind === 'adopt' && m.intervention.roomId === source.id)
}

export function fileGrant(s: CollabSession, roomId: string) {
  const latest = s.messages.findLast(m => m.stageIndex === s.stageIndex && m.intervention &&
    ['grant', 'revoke'].includes(m.intervention.kind) && 'roomId' in m.intervention && m.intervention.roomId === roomId)
  if (latest?.intervention?.kind === 'grant') return latest
}

export function fileInputs(s: CollabSession) {
  const grants = new Map<string, CollabMessage>()
  for (const m of s.messages) {
    const action = m.intervention
    if (m.stageIndex !== s.stageIndex || (action?.kind !== 'grant' && action?.kind !== 'revoke') ||
      action.targetId !== s.stages[s.stageIndex].actorId) continue
    if (action.kind === 'grant') grants.set(action.roomId, m)
    else grants.delete(action.roomId)
  }
  return [...grants.values()]
}

export function canGrant(s: CollabSession, actors: TeamActor[], me: number, room: Room) {
  const stage = s.stages[s.stageIndex]
  return canIntervene(s, me, room) && !s.gate?.approval && !s.gate?.verification && !s.gate?.contract &&
    actors.some(a => a.id === stage.actorId && a.kind === 'bot' && a.enabled)
}

function assignmentField(s: CollabSession) {
  const stage = s.stages[s.stageIndex]
  const gate = s.gate
  if (!gate || gate.verification || gate.contract || gate.ownerActorId !== (gate.approval ? stage.approverId : stage.actorId)) return
  if (gate.approval) return 'approverId'
  if (allowsHumanExecution(stage.slot) && !stage.nodePolicy?.review && !s.messages.some(m => m.id === gate.id && m.questions)) return 'actorId'
}

export function assignmentTargets(s: CollabSession, actors: TeamActor[], me: number, room: Room, req: Requirement) {
  const field = assignmentField(s)
  if (!field || !s.workflowSnapshot?.cloud || !canIntervene(s, me, room)) return []
  const stage = s.stages[s.stageIndex]
  const pool = s.workflowSnapshot.pool
  const coder = s.stages.findIndex(st => st.slot === 'coder')
  const tester = s.stages.findIndex(st => st.slot === 'tester')
  // A signed delivery replays the original operator and approval chain.
  if (coder >= 0 && req.projects.length && (tester < 0 || s.stageIndex < tester)) return []
  return eligibleHumans(actors, actors.find(a => a.id === me)?.teamId ?? 0, true).filter(actor => {
    if (actor.id === me || room.invitedIds.includes(actor.id) || (pool && !pool.includes(actor.id))) return false
    if (field === 'actorId' && stage.capability && !abilities(actor).includes(stage.capability)) return false
    const stages = s.stages.map((st, i) => ({
      ...st, slot: st.slot as Step['slot'], label: st.title, id: st.id!, inputs: st.inputs!,
      ...(i === s.stageIndex && { [field]: actor.id }),
    }))
    try { validateSeparation(stages) } catch { return false }
    return true
  })
}

export function intervene(s: CollabSession, actors: TeamActor[], me: number, room: Room, req: Requirement, action: Action): CollabSession {
  const gate = s.gate
  const request = pendingRequest(s)
  const version = { revision: s.revision, requirementRevision: req.revision ?? 0 }
  const member = actors.find(a => a.id === me && a.enabled && a.kind === 'human')
  if (!member || !room.isMember || room.readOnly || req.id !== s.requirementId || !Number.isSafeInteger(version.requirementRevision))
    throw Error('当前无法处理协作')
  function record(intervention: Intervention, text: string) {
    if (!text.trim() || text.length > 8000) throw Error('请输入 1 至 8000 字的消息')
    const entry: CollabMessage = { id: crypto.randomUUID(), type: 'human', actorId: me, stageIndex: s.stageIndex,
      createdAt: new Date().toISOString(), text, intervention }
    return { ...s, messages: [...s.messages, entry] }
  }
  if (action.kind === 'confirm') {
    if (!request || gate?.ownerActorId !== me || gate.id !== action.requestId || typeof action.accepted !== 'boolean')
      throw Error('请等待指定负责人确认')
    const result = record({ ...version, kind: 'confirm', accepted: action.accepted, requestId: gate.id }, action.text.trim())
    return { ...result, gate: request.previousGate, status: request.previousGate ? 'blocked' : 'running' }
  }
  if (!canIntervene(s, me, room)) throw Error('当前无法处理协作')
  if (action.kind === 'assign') {
    const field = assignmentField(s)
    const targetId = action.targetId
    if (!field || !gate || !assignmentTargets(s, actors, me, room, req).some(a => a.id === targetId))
      throw Error('节点成员无法在当前团队执行，请重新选择')
    const result = record({ ...version, kind: 'assign', field, from: me, targetId }, action.text.trim())
    const stages = s.stages.map((stage, i) => i === s.stageIndex ? { ...stage, [field]: targetId } : stage)
    return { ...result, stages, gate: { ...gate, ownerActorId: targetId } }
  }
  const source = room.messages.find(m => m.id === action.roomId)
  if (!source) throw Error('原消息不可用')
  const origin = { ...version, roomId: source.id, authorId: source.actorId, seq: source.seq }
  if (action.kind === 'grant' || action.kind === 'revoke') {
    const grant = fileGrant(s, source.id)
    if (!source.attachment || source.kind !== 'file' || !canGrant(s, actors, me, room) ||
      (action.kind === 'grant' ? grant : !grant || grant.actorId !== me)) throw Error('当前无法处理协作')
    const targetId = s.stages[s.stageIndex].actorId
    return record({ ...origin, kind: action.kind, name: source.attachment.name, targetId },
      action.kind === 'grant' ? excerpt(action.text) : source.attachment.name)
  }
  if (source.kind !== 'message') throw Error('原消息不可用')
  if (action.kind === 'adopt') {
    if (!canAdopt(s, source)) throw Error('当前无法处理协作')
    return record({ ...origin, kind: 'adopt' }, source.text)
  }
  const targetId = action.targetId
  if (s.status === 'failed' || targetId === me || !room.memberIds.includes(targetId) ||
      !eligibleHumans(actors, member.teamId, !!s.workflowSnapshot?.cloud, me).some(a => a.id === targetId))
    throw Error('请指定一位其他团队成员')
  const result = record({ ...origin, kind: 'request', targetId, quotedText: source.text, previousGate: gate }, action.text.trim())
  const entry = result.messages.at(-1)!
  return { ...result, status: 'blocked', gate: { id: entry.id, ownerActorId: targetId, reason: entry.text, kind: 'question' } }
}
