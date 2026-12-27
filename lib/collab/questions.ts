import type { CollabMessage, CollabSession } from './types'

export interface Question {
  id: string
  question: string
  options?: string[]
  multiple?: boolean
  dependsOn?: string[]
  when?: { id: string, option: string }
  why?: string
  topic?: string
  reconfirm?: boolean
  prior?: { cardId: string, questionId: string, answerId: string }
}

export interface Answer {
  id: string
  answer: string
  revisionOf?: string
}

function invalid(): never {
  throw Error('题单格式或依赖关系无效')
}

function requiredText(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) invalid()
  return value.trim()
}

function readList(value: unknown) {
  if (!Array.isArray(value) || value.length > 100) invalid()
  const items = Array.from(value, requiredText)
  if (items.some(item => /[\r\n]/.test(item)) || new Set(items).size !== items.length) invalid()
  return items
}

function readQuestion(raw: unknown): Question {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalid()
  const row = raw as Record<string, unknown>
  const item: Question = { id: requiredText(row.id), question: requiredText(row.question) }
  if (item.id.length > 128 || /[\r\n]/.test(item.id)) invalid()
  if (row.topic !== undefined) {
    item.topic = requiredText(row.topic)
    if (item.topic.length > 128 || /[\r\n]/.test(item.topic)) invalid()
  }
  if (row.reconfirm !== undefined) {
    if (typeof row.reconfirm !== 'boolean') invalid()
    item.reconfirm = row.reconfirm
  }
  if (row.why !== undefined) item.why = requiredText(row.why)
  if (row.options !== undefined) {
    item.options = readList(row.options)
    if (!item.options.length) invalid()
  }
  if (row.multiple !== undefined) {
    if (typeof row.multiple !== 'boolean' || (row.multiple && !item.options)) invalid()
    item.multiple = row.multiple
  }
  if (row.dependsOn !== undefined) item.dependsOn = readList(row.dependsOn)
  if (row.when !== undefined) {
    if (!row.when || typeof row.when !== 'object' || Array.isArray(row.when)) invalid()
    const condition = row.when as Record<string, unknown>
    item.when = { id: requiredText(condition.id), option: requiredText(condition.option) }
    if (!item.dependsOn?.includes(item.when.id)) item.dependsOn = [...(item.dependsOn ?? []), item.when.id]
  }
  return item
}

export function questionGraph(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 100) invalid()
  const rows = Array.from(raw, readQuestion)
  const byId = new Map(rows.map(row => [row.id, row]))
  if (byId.size !== rows.length) invalid()
  const ordered = new Map<string, Question>()
  const visiting = new Set<string>()
  function check(row: Question) {
    if (ordered.has(row.id)) return
    if (visiting.has(row.id)) invalid()
    visiting.add(row.id)
    if (row.when && !byId.get(row.when.id)?.options?.includes(row.when.option)) invalid()
    for (const id of row.dependsOn ?? []) {
      const parent = byId.get(id)
      if (!parent) invalid()
      check(parent)
    }
    visiting.delete(row.id)
    ordered.set(row.id, row)
  }
  rows.forEach(check)
  return { rows, ordered }
}

export function readQuestions(raw: unknown): Question[] | undefined {
  if (raw === undefined) return undefined
  return questionGraph(raw).rows
}

export function excludesBranch(parent: Question, answer: string, option: string) {
  const selections = parent.multiple ? answer.split('\n') : [answer]
  // Free text can qualify an answer. Only an explicit choice rules out a branch.
  return !selections.includes(option) && selections.every(value => parent.options?.includes(value))
}

export function progress(s: CollabSession, card: CollabMessage) {
  const answers = s.messages.flatMap(m => m.type === 'human' && m.answerTo === card.id && Array.isArray(m.answers)
    ? m.answers.filter(item => typeof item?.id === 'string' && typeof item.answer === 'string' && item.answer.trim())
    : [])
  let graph: ReturnType<typeof questionGraph>
  try {
    graph = questionGraph(card.questions)
  } catch {
    // Damaged history must never unlock a gate or break the conversation view.
    return { visible: [], skipped: [], done: false, answers }
  }
  const { rows, ordered } = graph
  const answered = new Map(answers.map(({ id, answer }) => [id, answer]))
  const excluded = new Set<string>()
  const weights = new Map<string, number>()

  // Visit each dependency once, even when many questions share the same prerequisite.
  for (const row of ordered.values()) {
    if (row.dependsOn?.some(id => excluded.has(id))) {
      excluded.add(row.id)
      continue
    }
    if (!row.when) continue
    const answer = answered.get(row.when.id)
    if (answer && excludesBranch(ordered.get(row.when.id)!, answer, row.when.option)) excluded.add(row.id)
  }

  const pending = rows.filter(row => !answered.has(row.id) && !excluded.has(row.id))
  for (const row of pending) {
    for (const id of row.dependsOn ?? []) weights.set(id, (weights.get(id) ?? 0) + 1)
  }
  const visible = pending.filter(row => !row.dependsOn?.some(id => !answered.has(id)))
    .sort((a, b) => (weights.get(b.id) ?? 0) - (weights.get(a.id) ?? 0))
    .slice(0, 2)
  return { visible, skipped: rows.filter(row => excluded.has(row.id)), done: !pending.length, answers: answers.filter(a => !excluded.has(a.id)) }
}

export function validateAnswers(s: CollabSession, card: CollabMessage, answers: Answer[]): Answer[] {
  const { visible } = progress(s, card)
  if (!visible.length || !Array.isArray(answers) || answers.length !== visible.length)
    throw Error('请完整回答本轮问题')
  return visible.map((row, index) => {
    const item = answers[index]
    if (item?.id !== row.id) throw Error('题单已更新，请核对当前问题')
    if (typeof item.answer !== 'string' || !item.answer.trim()) throw Error('请完整回答本轮问题')
    if (item.answer.length > 8000) throw Error('每题回答最多 8000 个字符')
    const answer = item.answer.trim()
    if (!row.multiple) return { id: row.id, answer }
    const values = answer.split(/\r?\n/).map(value => value.trim())
    if (values.some(value => !value) || new Set(values).size !== values.length)
      throw Error('请检查多选答案')
    return { id: row.id, answer: values.join('\n') }
  })
}
