import type { CollabSession, CollabMessage } from './types'
import type { Finding, ReviewAction } from './node-output'
import { documentOrigin, nodeInputs, stageInput } from './flow-inputs'

type Input = ReturnType<typeof nodeInputs>[number]
export type Recheck = { findingId: string, status: string, quote: string, evidence: string }
export type Check = Recheck & { inputId: string, documentId?: string }
export type Basis = { inputId: string, documentId?: string, quote: string }

export function reviewRecords(session: CollabSession) {
  const items = new Map<string, {
    finding: Finding, source: CollabMessage, history: CollabMessage[], checks: CollabMessage[],
    status: 'open' | 'close' | 'withdraw',
  }>()
  for (const message of session.messages) {
    for (const finding of message.nodeOutput?.findings ?? [])
      items.set(finding.id, { finding, source: message, history: [], checks: [], status: 'open' })
    for (const check of message.nodeOutput?.rechecks ?? []) {
      const record = items.get(check.findingId)
      if (!record) continue
      record.checks.push(message)
      if (check.status !== 'resolved' && record.status !== 'withdraw') record.status = 'open'
    }
    if (message.reviewAction) {
      const record = items.get(message.reviewAction.id)
      if (!record) continue
      record.history.push(message)
      record.status = message.reviewAction.action === 'reopen' ? 'open' : message.reviewAction.action
    }
  }
  return Array.from(items.values()).map(record => ({ ...record, stage: session.stages[record.source.stageIndex!] }))
}

function previousInput(s: CollabSession, id: string) {
  const message = s.messages.find(m => m.id === id)
  if (!message) throw Error('评审引用的上游已缺失')
  return message
}

function lines(...parts: (string | undefined)[]) {
  return [...new Set(parts.flatMap(p => p?.split('\n').map(line => line.trim()).filter(Boolean) ?? []))]
}

export function reviewScope(s: CollabSession, inputs: Input[]) {
  if (!s.stages[s.stageIndex].nodePolicy?.review) return []
  const records = reviewRecords(s)
  return inputs.flatMap(input => {
    const prior = s.messages.findLast(m => m.stageIndex === s.stageIndex && m.nodeOutput?.inputs.some(id =>
      previousInput(s, id).stageIndex === s.stages.findIndex(stage => stage.id === input.id)))
    const oldId = prior?.nodeOutput?.inputs.find(id => s.stages[previousInput(s, id).stageIndex!]?.id === input.id)
    if (!oldId) return []
    const old = previousInput(s, oldId)
    const beforeReview = s.messages.slice(0, s.messages.indexOf(prior!))
    const beforeIds = new Set(beforeReview.map(m => m.docId))
    const oldDoc = s.docs.findLast(d => beforeIds.has(d.id) && documentOrigin(s, d.id) === old)
    if (oldId === input.messageId && oldDoc?.id === input.documentId) return []
    const before = lines(old.nodeOutput?.body, oldDoc?.markdown, old.text)
    const after = lines(input.output, input.document, input.text)
    const removed = before.filter(line => !after.includes(line))
    const added = after.filter(line => !before.includes(line))
    const findings = records.filter(r => r.source.stageIndex === s.stageIndex && r.status !== 'withdraw' &&
      previousInput(s, r.finding.inputId).stageIndex === old.stageIndex).map(r => ({
      ...r.finding, status: r.status, lastAction: r.history.at(-1)?.reviewAction,
      affected: removed.some(line => line.includes(r.finding.quote)) ||
        !after.some(line => line.includes(r.finding.quote)),
    }))
    return [{ previousId: old.id, previousDocId: oldDoc?.id, inputId: input.messageId!, documentId: input.documentId,
      added, removed, findings }]
  })
}

export function checkReviewHistory(s: CollabSession, inputs: Input[], rows: Recheck[], pending: string[]): Check[] {
  const targets = reviewScope(s, inputs).flatMap(change => change.findings.map(finding => ({ change, finding })))
  const checked = new Set<string>()
  const checks = rows.map(row => {
    const target = targets.find(item => item.finding.id === row.findingId)
    const input = inputs.find(item => item.messageId === target?.change.inputId)
    if (!input || !row.evidence?.trim() || !row.quote?.trim() || checked.has(row.findingId) || !['open', 'resolved', 'recurred'].includes(row.status) ||
        (row.status === 'recurred' && target?.finding.status !== 'close') ||
        ![input.output, input.document, input.text].some(text => text?.includes(row.quote)))
      throw Error('复核须逐项引用当前版本原文')
    checked.add(row.findingId)
    if (row.status !== 'resolved') pending.push('待复核 · ' + target!.finding.text)
    return { ...row, inputId: input.messageId!, documentId: input.documentId }
  })
  for (const { finding } of targets) if (!checked.has(finding.id)) pending.push('待复核 · ' + finding.text)
  return checks
}

export function reviewBasis(s: CollabSession, finding: Finding, action: ReviewAction): Basis {
  const origin = previousInput(s, finding.inputId)
  const latest = stageInput(s, origin.stageIndex!)
  const basis = action.basis
  if (!basis?.quote?.trim() || basis.quote.length > 1200 || basis.inputId !== latest.messageId ||
      basis.documentId !== latest.documentId || ![latest.output, latest.document, latest.text].some(text => text?.includes(basis.quote)))
    throw Error('请关联当前版本和解决依据原文')
  return basis
}

export function reviewInputs(s: CollabSession, stageIndex: number) {
  return reviewRecords(s).filter(r => r.source.stageIndex === stageIndex).map(r => ({
    ...r.finding, actorId: r.source.actorId, reviewId: r.source.id, status: r.status,
    history: r.history.map(m => ({ actorId: m.actorId, createdAt: m.createdAt, ...m.reviewAction })),
    rechecks: r.checks.map(m => ({ reviewId: m.id, ...m.nodeOutput!.rechecks!.find(c => c.findingId === r.finding.id) })),
  }))
}
