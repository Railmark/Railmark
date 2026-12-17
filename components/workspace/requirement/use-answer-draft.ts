import { useEffect, useState } from 'react'
import type { Handoff, Question } from '../../../lib/planning/types'

interface AnswerEdit {
  before: string
  answer: string
}

interface ReviewDraft {
  base: Handoff
  edits: Map<string, AnswerEdit>
  reason?: string
  marked: Set<string>
}

// Only merge answers from the same submitted revision and the same recipients.
function compatible(base: Handoff, latest: Handoff) {
  if (latest.status !== 'product' || latest.revision !== base.revision ||
    latest.requirementId !== base.requirementId || latest.productActorId !== base.productActorId ||
    latest.engineerId !== base.engineerId || latest.snapshot !== base.snapshot ||
    latest.questions.length !== base.questions.length) return false
  const revisions = new Map(base.questions.map(q => [q.id, q.revision]))
  return latest.questions.every(q => revisions.get(q.id) === q.revision)
}

export function useAnswerDraft(round: Handoff, onDirty: (dirty: boolean) => void) {
  const [draft, setDraft] = useState<ReviewDraft>()
  const detached = !!draft && !compatible(draft.base, round)
  const current = draft ?? { base: round, edits: new Map<string, AnswerEdit>(), marked: new Set<string>() }
  const source = detached ? current.base : round
  const conflicts = new Map<string, Question>()
  const edited = new Set<string>()
  const questions = source.questions.map(q => {
    const edit = current.edits.get(q.id)
    const needsRevision = current.reason !== undefined && current.marked.has(q.id)
    if (!edit || edit.answer === q.answer) return current.reason === undefined ? q : { ...q, needsRevision }
    edited.add(q.id)
    if (q.answer !== edit.before) conflicts.set(q.id, q)
    return { ...q, answer: edit.answer, needsRevision, answerAt: undefined, answerActorId: undefined, answerActorName: undefined }
  })

  // A remote save identical to our edit acknowledges it. It must not reappear on the next update.
  if (!detached && draft && draft.base !== round) {
    const edits = new Map([...draft.edits].filter(([id]) => edited.has(id)))
    setDraft(edits.size || draft.reason !== undefined ? { ...draft, base: round, edits } : undefined)
  }

  const dirty = edited.size > 0 || current.reason !== undefined
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])

  function change(id: string, answer: string, resolve = false) {
    const latest = round.questions.find(q => q.id === id)
    if (!latest || detached) return
    const edits = new Map(current.edits)
    if (answer === latest.answer) edits.delete(id)
    else edits.set(id, { before: resolve ? latest.answer : edits.get(id)?.before ?? latest.answer, answer })
    setDraft(edits.size || current.reason !== undefined ? { ...current, edits } : undefined)
  }

  function mark(id: string, checked: boolean) {
    const marked = new Set(current.marked)
    if (checked) marked.add(id)
    else marked.delete(id)
    setDraft({ ...current, marked })
  }

  function setReason(reason?: string) {
    if (reason === undefined && !current.edits.size) setDraft(undefined)
    else setDraft({ ...current, reason, marked: reason === undefined ? new Set() : current.marked })
  }

  return {
    dirty, detached, edited, conflicts, questions, change, mark, reason: current.reason, setReason,
    reset: () => setDraft(undefined),
  }
}
