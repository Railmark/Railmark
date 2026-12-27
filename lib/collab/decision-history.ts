import { excludesBranch, progress, questionGraph, type Question } from './questions'
import type { CollabSession, CollabMessage } from './types'

function meaning(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s，。？?！!,、:：]/g, '')
    .replace(/^(?:请问|想确认|请确认)/, '')
    .replace(/(?:是否|需不需要|要不要|可不可以|能不能)/g, '是否')
    .replace(/(?:多长时间|多久|多少天|几天|多长|多长时长|天数|期限|时间)/g, '时长')
    .replace(/(?:保存|留存|保留)/g, '保留')
    .replace(/(?:上限|最大数量|最多|最大数)/g, '上限')
    .replace(/(?:是|为)?(?:多少|什么|哪种|哪一个|哪个|哪一项)$/, '')
    .replace(/(?:吗|呢)$/, '')
}

function sameTopic(a: Question, b: Question) {
  if (a.topic && b.topic) return a.topic === b.topic
  const key = meaning(a.question)
  return !!key && key === meaning(b.question)
}

function matchesOptions(row: Question, answer: string) {
  if (!row.options) return true
  return (row.multiple ? answer.split('\n') : [answer]).every(value => row.options!.includes(value))
}

function dependencies(s: CollabSession, current: number) {
  const related = new Set([current])
  for (let i = current; i >= 0; i--) {
    if (related.has(i)) for (const id of s.stages[i]?.inputs ?? []) related.add(s.stages.findIndex(st => st.id === id))
  }
  return related
}

function visibleTo(s: CollabSession, card: CollabMessage, reply: CollabMessage, current: number) {
  const related = dependencies(s, current)
  return !s.workflowSnapshot || related.has(card.stageIndex!) || related.has(reply.returnTo!)
}

export function decisionsIn(s: CollabSession, scoped = false) {
  const cards = new Map(s.messages.filter(m => m.questions).map(m => [m.id, m]))
  const active: { card: CollabMessage, question: Question, reply: CollabMessage, answer: string }[] = []
  for (const reply of s.messages) {
    const card = reply.answerTo && cards.get(reply.answerTo)
    if (!card || reply.type !== 'human' || (scoped && !visibleTo(s, card, reply, s.stageIndex))) continue
    for (const row of reply.answers ?? []) {
      const question = card.questions!.find(q => q.id === row.id)
      if (!question) continue
      const old = active.findLastIndex(item => sameTopic(item.question, question) &&
        visibleTo(s, item.card, item.reply, card.stageIndex!) && (item.card.stageIndex === card.stageIndex ||
          question.prior?.answerId === item.reply.id))
      if (old >= 0) {
        const previous = active[old]
        active.splice(old, 1)
        if (row.answer !== previous.answer) {
          const removed = new Set([previous.question.id])
          for (const child of questionGraph(previous.card.questions).ordered.values()) {
            if (child.dependsOn?.some(id => removed.has(id))) removed.add(child.id)
          }
          for (let i = active.length - 1; i >= 0; i--) {
            if (active[i].card === previous.card && removed.has(active[i].question.id)) active.splice(i, 1)
          }
        }
      }
      active.push({ card, question, reply, answer: row.answer })
    }
  }
  return active
}

export function prepareSheet(s: CollabSession, questions: Question[]) {
  const history = decisionsIn(s, true)
  const { ordered } = questionGraph(questions)
  const pending: Question[] = []
  const aliases = new Map<string, string>()
  const reused = new Map<string, string>()
  const skipped = new Set<string>()
  for (const row of ordered.values()) {
    const dependencies = row.dependsOn ?? []
    const parent = row.when && ordered.get(row.when.id)!
    const selected = row.when && reused.get(row.when.id)
    if (dependencies.some(id => skipped.has(id)) || (selected && excludesBranch(parent!, selected, row.when!.option))) {
      skipped.add(row.id)
      continue
    }
    const matches = history.filter(item => sameTopic(item.question, row))
    const previous = matches.at(-1)
    const ambiguous = matches.some(item => item.answer !== previous?.answer)
    const changedMeaning = previous && meaning(previous.question.question) !== meaning(row.question)
    const sameShape = previous && !!previous.question.multiple === !!row.multiple
    const canReuse = previous && !ambiguous && !changedMeaning && sameShape && matchesOptions(row, previous.answer) && !row.reconfirm &&
      dependencies.every(id => reused.has(id))
    if (canReuse) {
      reused.set(row.id, previous.answer)
      continue
    }
    const dependsOn = [...new Set(dependencies.filter(id => !reused.has(id)).map(id => aliases.get(id) ?? id))]
    const when = row.when && !selected ? { ...row.when, id: aliases.get(row.when.id) ?? row.when.id } : undefined
    const duplicate = pending.find(item => sameTopic(item, row) && meaning(item.question) === meaning(row.question) &&
      JSON.stringify([item.dependsOn, item.when, item.options, item.multiple]) ===
      JSON.stringify([dependsOn, when, row.options, row.multiple]))
    if (duplicate) {
      aliases.set(row.id, duplicate.id)
      continue
    }
    const prior = previous && { cardId: previous.card.id, questionId: previous.question.id, answerId: previous.reply.id }
    pending.push({ ...row, dependsOn, when, prior })
  }
  return { pending, reused: [...reused.keys()], skipped: [...skipped] }
}

export function decisionInputs(s: CollabSession, scoped: boolean) {
  const active = decisionsIn(s, scoped)
  return s.messages.filter(card => card.questions).flatMap(card => {
    const answers = active.filter(item => item.card === card)
    if (!answers.length) return []
    return [{ cardId: card.id, requirementDocId: card.questionDocId, answers: answers.map(item => ({
      id: item.question.id, answer: item.answer, question: item.question.question, topic: item.question.topic,
    })), notApplicable: progress(s, card).skipped.map(q => q.question) }]
  })
}

export function reviseAnswer(s: CollabSession, actor: number, answerId: string, questionId: string, input: string): CollabSession {
  const previous = decisionsIn(s).find(item => item.reply.id === answerId && item.question.id === questionId)
  if (!previous || previous.reply.actorId !== actor || s.status === 'completed' || s.gate?.verification ||
      s.gate?.contract || (s.gate && s.gate.ownerActorId !== actor) || s.messages.some(m => m.id === s.gate?.id && m.questions))
    throw Error('当前无法修改此答复')
  const { card, question } = previous
  const answer = input.trim()
  if (!answer || answer.length > 8000 || answer === previous.answer) throw Error('请填写修改后的答复')
  const stageIndex = Math.min(card.stageIndex!, previous.reply.returnTo ?? card.stageIndex!)
  if (stageIndex > s.stageIndex) throw Error('当前无法修改此答复')
  const entry: CollabMessage = {
    id: crypto.randomUUID(), actorId: actor, type: 'human', stageIndex: s.stageIndex, returnTo: stageIndex,
    answerTo: card.id, answers: [{ id: question.id, answer, revisionOf: answerId }],
    text: question.question + '\n' + previous.answer + ' → ' + answer, createdAt: new Date().toISOString(),
  }
  return { ...s, stageIndex, status: 'running', gate: undefined, messages: [...s.messages, entry] }
}
