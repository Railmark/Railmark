import { t } from '../i18n'
import type { Handoff, Question } from './types'
import { check } from './workspace'

function sameSources(a: Question,b:Question) {
  const left=a.sources??[],right=b.sources??[]
  return left.length===right.length && left.every((s,i)=>s.commentId===right[i].commentId && s.requirementId===right[i].requirementId)
}

function sameContent(a: Question, b: Question) {
  return (
    (a.clause || "") === (b.clause || "") && sameSources(a,b) && a.question.trim() === b.question.trim() &&
    a.suggestion.trim() === b.suggestion.trim() &&
    a.impact.trim() === b.impact.trim() &&
    a.required === b.required
  )
}

function keyed(items: Question[]) {
  const map = new Map(items.map((q) => [q.id, q]))
  check(items.length && items.every((q) => q.id?.trim()), t('问题缺少独立 ID'))
  check(map.size === items.length, t('问题 ID 重复'))
  return map
}

export function revise(questions: Question[], history: Handoff[], prev?: Handoff, sourceChanged = false): Question[] {
  keyed(questions)
  const current = new Map(prev?.questions.map((q) => [q.id, q]))
  const used = new Set(history.flatMap((h) => h.questions.map((q) => q.id)))
  return questions.map(({ id, revision, question, suggestion, impact, required, sources, clause }) => {
    const old = current.get(id)
    check(revision === (old?.revision ?? 0) && (old || !used.has(id)), t('问题修订冲突或 ID 已使用'))
    const next: Question = {
      id,
      ...(clause ? {clause} : {}),
      ...(sources ? {sources} : {}),
      revision: revision + 1,
      question,
      suggestion,
      impact,
      required,
      answer: '',
      answerState: 'empty',
    }
    if (sources) check(sources.length && impact.trim(), t('请核对原评论和适用范围'))
    if (!old) return next
    check(sameSources(old,next), t('原评论引用不能更换或移除'))
    // An unchanged unanswered question has no conclusion to invalidate.
    if (sameContent(old, next) && !(sourceChanged && old.answer)) return { ...old, needsRevision: false }
    const previousAnswer = old.answer || old.previousAnswer
    const previousSource = old.answer
      ? {
          actorId: old.answerActorId,
          actorName: old.answerActorName,
          at: old.answerAt,
          revision: old.revision,
          state: old.answerState,
        }
      : old.previousSource
    return previousAnswer ? { ...next, answerState: 'invalid', previousAnswer, previousSource } : next
  })
}

export function answer(questions: Question[], prev: Handoff, event: Handoff): Question[] {
  const updates = keyed(questions)
  check(updates.size === prev.questions.length, t('问题数量有变更'))
  const partial = questions.some((q) => q.needsRevision)
  return prev.questions.map((q) => {
    const input = updates.get(q.id)
    check(input && input.revision === q.revision, t('问题修订已过期，请重新核对'))
    check(sameContent(q, input), t('问题错位，请核对原文'))
    const value = input.answer.trim()
    const final = event.action === 'confirm'
    const needsRevision = event.action === 'return' && (!partial || !!input.needsRevision)
    if (final && q.required) check(value, t('必答项仍有未填写的结论'))
    if (!final && value === q.answer) return { ...q, needsRevision }
    return {
      ...q,
      needsRevision,
      answer: value,
      answerState: value ? (final ? 'confirmed' : 'draft') : q.previousAnswer ? 'invalid' : 'empty',
      answerActorId: event.actorId,
      answerActorName: event.actorName,
      answerAt: event.createdAt,
    }
  })
}
