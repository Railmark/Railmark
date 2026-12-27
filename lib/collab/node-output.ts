import type { CollabDoc, CollabMessage, CollabSession } from './types'
import type { Outcome } from './documents'
import { nodeInputs } from './flow-inputs'
import { decisionInputs } from './decision-history'
import { checkReviewHistory, reviewBasis, reviewRecords, type Basis, type Check, type Recheck } from './review-checks'
export { reviewRecords } from './review-checks'

export type ReviewAction = { id: string, action: 'close' | 'withdraw' | 'reopen', evidence: string, basis?: Basis }
export interface Finding {
  id: string
  inputId: string
  quote: string
  text: string
}
export interface NodeOutput {
  name: string
  body: string
  inputs: string[]
  findings: Finding[]
  decisions: { cardId: string, questionId: string, clause: string, acceptance?: string }[]
  rechecks?: Check[]
}

export function parseNodeResult(value: Record<string, unknown>) {
  const output = typeof value.output === 'string' ? value.output.trim() : ''
  if (output.length > 12000) throw Error('节点产物过长')
  const rows = (key: string, fields: string[]) => {
    const raw = value[key]
    if (raw === undefined) return []
    if (!Array.isArray(raw) || raw.length > 50) throw Error('节点记录格式无效')
    return raw.map((row: Record<string, unknown>) => {
      if (!row || fields.some(k => typeof row[k] !== 'string' || !(row[k] as string).trim() || (row[k] as string).length > 1200))
        throw Error('节点记录缺少引用或证据')
      return Object.fromEntries(fields.map(k => [k, (row[k] as string).trim()]))
    })
  }
  return {
    output,
    findings: rows('findings', ['inputId', 'quote', 'text']) as Omit<Finding, 'id'>[],
    decisions: rows('decisions', ['cardId', 'questionId', 'clause']) as NodeOutput['decisions'],
    acceptanceLinks: rows('acceptanceLinks', ['cardId', 'questionId', 'clause']) as NodeOutput['decisions'],
    rechecks: rows('rechecks', ['findingId', 'quote', 'status', 'evidence']) as Recheck[],
  }
}

export function nodeOutput(s: CollabSession, result: Outcome, doc?: CollabDoc): NodeOutput | undefined {
  const stage = s.stages[s.stageIndex]
  const policy = stage.nodePolicy
  if (!policy) return
  const inputs = nodeInputs(s, s.stageIndex)
  const body = [result.output || result.summary, result.codeRecords].filter(Boolean).join('\n\n')
  if (body.length > 12000) throw Error('节点产物过长')
  const findings: Finding[] = []
  if (policy.review) {
    for (const finding of result.findings ?? []) {
      const input = inputs.find(row => row.messageId === finding.inputId)
      if (!input || ![input.text, input.output, input.document].some(text => text?.includes(finding.quote)))
        throw Error('评审意见必须引用上游产物中的原文')
      if (findings.some(f => f.inputId === finding.inputId && f.quote === finding.quote && f.text === finding.text)) continue
      findings.push({ ...finding, id: crypto.randomUUID() })
    }
    if (!result.questions && !result.question && !findings.length && !result.passed)
      result.unverifiedItems.push('评审未给出通过结论或可核对的意见')
  }
  if (policy.outputName && !result.output) result.unverifiedItems.push('未提供指定产物正文')
  const rechecks = policy.review ? checkReviewHistory(s, inputs, result.rechecks ?? [], result.unverifiedItems) : []
  if (rechecks.some(row => row.status !== 'resolved') || result.unverifiedItems.some(item => item.startsWith('待复核 · ')))
    result.passed = false
  const decisions: NodeOutput['decisions'] = []
  const formal = doc?.kind === 'requirement'
  for (const card of decisionInputs(s, true)) {
    for (const answer of card.answers) {
      const row = result.decisions?.find(d => d.cardId === card.cardId && d.questionId === answer.id)
      const acceptance = result.acceptanceLinks?.find(d => d.cardId === card.cardId && d.questionId === answer.id)?.clause
      const valid = row && (formal
        ? doc.baseline?.some(r => !r.revisedBy && r.text.includes(row.clause)) &&
          acceptance && doc.acceptance?.some(ac => ac.includes(acceptance))
        : body.includes(row.clause))
      if (row && valid) decisions.push({ ...row, ...(formal && { acceptance }) })
      else if (!result.questions && !result.question) {
        result.unverifiedItems.push('待落实答复 · ' + answer.id + ' · ' + answer.answer)
        result.passed = false
      }
    }
  }
  return { name: policy.outputName || stage.title, body, inputs: inputs.map(input => input.messageId!),
    findings, decisions, ...(rechecks.length && { rechecks }) }
}

export function reviewMessage(session: CollabSession, actor: number, action: ReviewAction) {
  if (session.status === 'completed' || !['close', 'withdraw', 'reopen'].includes(action.action))
    throw Error('当前无法处理评审意见')
  const record = reviewRecords(session).find(item => item.finding.id === action.id)
  if (!record || ![session.creatorActorId, record.stage.approverId].includes(actor)) throw Error('请由发起人或指定审批人处理评审意见')
  if (action.action === 'reopen' ? record.status === 'open' : record.status !== 'open') throw Error('评审意见状态已变更')
  const evidence = action.evidence.trim()
  if (!evidence || evidence.length > 2000) throw Error('请填写处理依据')
  const basis = action.action === 'close' ? reviewBasis(session, record.finding, action) : undefined
  const entry: CollabMessage = {
    id: crypto.randomUUID(), stageIndex: record.source.stageIndex, type: 'human', actorId: actor,
    text: evidence, reviewAction: { id: action.id, action: action.action, evidence, basis }, createdAt: new Date().toISOString(),
  }
  return { ...session, messages: [...session.messages, entry], updatedAt: entry.createdAt }
}
