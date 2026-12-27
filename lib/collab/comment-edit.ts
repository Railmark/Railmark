import type { TeamActor } from '../cloud/types'
import { latest } from './documents'
import { assertRevisionAllowed } from './flow-inputs'
import { mention } from './relay'
import type { CollabComment, CollabSession } from './types'

export interface CommentEdit {
  commentIndex: number
  stageIndex: number
  row?: CollabComment
}

export function retryableRevision(s: CollabSession, index: number) {
  if (s.lease && Date.parse(s.lease.expiresAt) > Date.now()) return
  const latestAttempt = s.messages.findLast(m => m.commentIndex === index)
  return latestAttempt?.type === 'failed' || latestAttempt?.type === 'plan' ? latestAttempt : undefined
}

export function retryEdit(before: CollabSession, fresh: CollabSession, index: number, actorId: number, actors: TeamActor[]) {
  const original = before.comments[index]
  const row = fresh.comments[index]
  const attempt = retryableRevision(before, index)
  if (!attempt || row?.actorId !== actorId || original?.actorId !== actorId ||
      original.docId !== row.docId || original.anchor !== row.anchor || original.text !== row.text ||
      original.createdAt !== row.createdAt || retryableRevision(fresh, index)?.id !== attempt.id)
    throw Error('当前批注不可重试')
  return commentEdit(fresh, row, actors, index)
}

export function commentEdit(s: CollabSession, row: CollabComment, actors: TeamActor[], retryIndex?: number): CommentEdit | undefined {
  const doc = s.docs.find(item => item.id === row.docId)
  if (!doc || latest(s, doc.kind)?.id !== row.docId) throw Error('文档已更新，请对照新版后再提交批注')
  if (s.status === 'completed' || !row.text.trim()) throw Error('当前无法提交批注')
  const attempt = retryIndex === undefined ? undefined : retryableRevision(s, retryIndex)
  const target = attempt ? actors.find(a => a.id === attempt.actorId) : mention(row.text, actors)
  if (retryIndex !== undefined && (!attempt || !target?.enabled || target.kind !== 'bot')) throw Error('当前批注不可重试')
  if (target?.kind !== 'bot') return
  assertRevisionAllowed(s, doc.id)
  const stageIndex = attempt?.stageIndex ?? s.stages.findLastIndex((stage, i) => i <= s.stageIndex && stage.actorId === target.id)
  if (stageIndex > s.stageIndex || s.stages[stageIndex]?.actorId !== target.id) throw Error('请指定已参与当前协作的 Bot')
  if (s.gate && s.gate.ownerActorId !== row.actorId) throw Error('请由当前责任人发起修订')
  return retryIndex === undefined ? { commentIndex: s.comments.length, stageIndex, row } : { commentIndex: retryIndex, stageIndex }
}
