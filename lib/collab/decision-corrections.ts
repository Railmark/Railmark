import type { CollabSession, CollabDoc } from './types'
import type { Outcome } from './documents'
import { decisionsIn } from './decision-history'
import { documentOrigin } from './flow-inputs'

// A changed answer supersedes only its own recorded baseline link. The model
// must identify the new active clause and criterion before we can replace it.
export function decisionCorrections(s: CollabSession, before: CollabDoc | undefined, result: Outcome) {
  const corrections = [...result.corrections ?? []]
  if (!before?.baseline || result.questions || result.question) return corrections
  const origin = documentOrigin(s, before.id)
  const linked = origin?.nodeOutput?.decisions ?? []
  const decisions = decisionsIn(s, true)
  for (const current of decisions) {
    const answer = current.reply.answers?.find(row => row.id === current.question.id)
    const previous = current.question.prior ?? (answer?.revisionOf && {
      cardId: current.card.id, questionId: current.question.id, answerId: answer.revisionOf,
    })
    if (!previous || !origin || s.messages.indexOf(origin) >= s.messages.indexOf(current.reply)) continue
    const prior = s.messages.find(m => m.id === previous.answerId)?.answers?.find(a => a.id === previous.questionId)
    if (!prior || prior.answer === current.answer) continue
    const old = linked.find(d => d.cardId === previous.cardId && d.questionId === previous.questionId)
    if (!old) continue
    const matches = before.baseline.flatMap((row, i) => !row.revisedBy && row.text.includes(old.clause) ? [i] : [])
    if (!matches.length) continue
    const link = result.decisions?.find(d => d.cardId === current.card.id && d.questionId === current.question.id)
    const acceptance = result.acceptanceLinks?.find(d => d.cardId === current.card.id && d.questionId === current.question.id)
    const candidates = [...new Set([...result.requirements ?? [], ...corrections.map(item => item.text)])]
      .filter(text => link && text.includes(link.clause))
    const id = 'R' + (matches[0] + 1)
    const fix = corrections.find(item => item.id === id)
    if (matches.length !== 1 || candidates.length !== 1 || (fix && fix.text !== candidates[0]) ||
      !acceptance || !result.acceptance?.some(text => text.includes(acceptance.clause)) ||
      before.baseline[matches[0]].text === candidates[0] ||
      (old.acceptance && acceptance.clause !== old.acceptance && result.acceptance.some(text => text.includes(old.acceptance!))))
      throw Error('答复已变更，请明确修订原需求条款及验收标准')
    if (!fix) corrections.push({ id, text: candidates[0] })
  }
  return corrections
}
