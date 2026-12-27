import { isConsultationCancellation } from './consultation'
import { messageText } from './message-text'
import type { CollabDoc, CollabMessage, CollabSession, CollabStage } from './types'

export interface StageRecord {
  stage?: CollabStage
  index?: number
  consultation: boolean
  messages: CollabMessage[]
  documents: CollabDoc[]
  status: '阶段记录' | '咨询记录' | '未见通过记录' | '评审通过' | '人工裁定' |
    '执行失败' | '已取消' | '已退回' | '进行中' | '待确认' | '已完成'
}

export interface RecordRound {
  number: number
  records: StageRecord[]
}

function stageIndex(session: CollabSession, message: CollabMessage) {
  if (message.stageIndex != null && session.stages[message.stageIndex]) return message.stageIndex
  if (message.type === 'human') return undefined
  const index = session.stages.findIndex(stage => stage.actorId === message.actorId)
  if (index >= 0 && session.stages.findLastIndex(stage => stage.actorId === message.actorId) === index) return index
}

function recordStatus(session: CollabSession, record: StageRecord, current: boolean): StageRecord['status'] {
  const { messages, stage, index } = record
  const last = messages.at(-1)!
  if (record.consultation) return isConsultationCancellation(last) ? '已取消' : '咨询记录'
  if (last.returnTo != null) return '已退回'
  if (last.type === 'failed') return last.canceled ? '已取消' : '执行失败'
  if (current && index === session.stageIndex) {
    if (session.status === 'blocked') return '待确认'
    if (session.status === 'running') return '进行中'
    if (session.status === 'failed') return '执行失败'
  }
  if (stage?.slot === 'spec_reviewer') {
    // A review summary can also be an objection. Only the explicit decision links a reviewed version.
    const decision = messages.findLast(item => item.reviewedDocId && item.commentIndex == null &&
      record.documents.some(doc => doc.kind === 'requirement' && doc.id === item.reviewedDocId))
    if (decision?.type === 'summary' && decision.actorId === stage.actorId) return '评审通过'
    if (decision?.type === 'human') return '人工裁定'
    return '未见通过记录'
  }
  if (current && index === session.stageIndex && session.status === 'completed') return '已完成'
  return '阶段记录'
}

export function groupRecords(session: CollabSession): RecordRound[] {
  const rounds: RecordRound[] = []
  const docs = new Map(session.docs.map(doc => [doc.id, doc]))
  const questions = new Map<string, StageRecord>()
  const consultations = new Map<string, StageRecord>()
  let active: StageRecord | undefined
  let nextRound = true
  for (const message of session.messages) {
    if (message.reviewAction) continue
    const consultation = !!message.consultationId || !!message.advice
    const answer = message.answerTo && !consultation ? questions.get(message.answerTo) : undefined
    const index = stageIndex(session, message)
    const key = message.advice ? (message.advice.kind === 'ask' ? message.id : message.advice.requestId)
      : consultation ? [message.consultationId, message.actorId, index].join('/') : undefined
    let record = key ? consultations.get(key) : answer
    if (!record) {
      const stage = index == null ? undefined : session.stages[index]
      const regular = !consultation && message.commentIndex == null && !message.answerTo
      const restart = regular && active && (message.type === 'plan' && index === active.index ||
        index != null && active.index != null && index < active.index)
      if (!rounds.length || (regular && (nextRound || restart))) {
        rounds.push({ number: rounds.length + 1, records: [] })
        active = undefined
        nextRound = false
      }
      if (regular && active && active.index === index) record = active
      else {
        record = { stage, index, consultation, messages: [], documents: [], status: '阶段记录' }
        rounds.at(-1)!.records.push(record)
      }
      if (regular) {
        active = record
        nextRound = message.returnTo != null
      }
      if (key) consultations.set(key, record)
    }
    record.messages.push(message)
    if (answer && message.returnTo != null) nextRound = true
    if (message.questions?.length) questions.set(message.id, record)
    for (const id of [message.docId, message.reviewedDocId, message.retestBasis, message.questionDocId]) {
      const doc = id && docs.get(id)
      if (doc && !record.documents.includes(doc)) record.documents.push(doc)
    }
  }
  for (const round of rounds) {
    for (const record of round.records) record.status = recordStatus(session, record, record === active && !nextRound)
  }
  return rounds
}

export function matchesRecord(record: StageRecord, search: string, actorName: (id: number) => string) {
  if (!search) return true
  const terms = [record.stage?.title, record.status, ...record.documents.map(doc => doc.title + ' v' + doc.version)]
  for (const message of record.messages) {
    terms.push(actorName(message.actorId), messageText(message), ...(message.unverifiedItems ?? []))
    for (const item of message.questions ?? []) terms.push(item.id, item.question)
    for (const item of message.answers ?? []) terms.push(item.id, item.answer)
  }
  return terms.some(term => term?.toLowerCase().includes(search))
}
