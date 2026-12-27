import { expect, it } from 'vitest'
import { progress, readQuestions, validateAnswers, type Answer, type Question } from '@/lib/collab/questions'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

const base = { id: 'a', question: '提供导出吗？', options: ['提供', '暂不提供'] }
const child = { id: 'b', question: '导出哪些字段？', when: { id: 'a', option: '提供' } }
const other = { id: 'c', question: '谁能查看？' }
const msg = { actorId: 1, text: '', createdAt: '' }

function sheet(questions: Question[]) {
  const card: CollabMessage = { ...msg, id: 'card', type: 'question', questions }
  const session = { messages: [card] } as CollabSession
  const state = () => progress(session, card)
  function submit(...items: Answer[]) {
    const answers = validateAnswers(session, card, items)
    session.messages.push({ ...msg, id: String(session.messages.length), type: 'human', answerTo: card.id, answers })
  }
  return { card, session, state, submit }
}

it('校验题单结构、题号、选项与依赖关系，保留旧单题兼容', () => {
  expect(readQuestions(undefined)).toBeUndefined()
  expect(readQuestions([child, base])?.[0].dependsOn).toEqual(['a'])
  for (const invalid of [
    null, [], [null], [base, base], [{ ...base, id: ' ' }], [{ ...base, question: '' }],
    [{ ...base, options: ['提供', ' 提供 '] }], [{ ...base, options: ['提供\n不提供'] }],
    [{ ...other, multiple: true }], [{ ...base, dependsOn: ['a'] }], [child],
    [base, { ...child, when: { id: 'a', option: '未知' } }],
    [{ ...base, dependsOn: ['b'] }, child],
    Array.from({ length: 101 }, (_, i) => ({ ...base, id: String(i) })),
  ]) expect(() => readQuestions(invalid)).toThrow()
})

it('优先询问前置问题，每批最多两题，逐题保留自填原话', () => {
  const next = { id: 'd', question: '导出格式？', dependsOn: ['b'] }
  const { state, submit } = sheet([child, next, other, base, { id: 'e', question: '是否分区？' }])
  expect(state().visible.map(q => q.id)).toEqual(['a', 'c'])
  submit({ id: 'a', answer: '提供' }, { id: 'c', answer: ' 门店\n财务 ' })
  expect(state().visible.map(q => q.id)).toEqual(['b', 'e'])
  submit({ id: 'b', answer: '账单号' }, { id: 'e', answer: '不分区' })
  expect(state().visible.map(q => q.id)).toEqual(['d'])
  submit({ id: 'd', answer: 'CSV' })
  expect(state()).toMatchObject({ visible: [], done: true, skipped: [] })
  expect(state().answers[1].answer).toBe('门店\n财务')
})

it('仅明确选择其他选项时跳过分支，自填的不确定答复保留后续题', () => {
  const next = { id: 'd', question: '导出格式？', dependsOn: ['b'] }
  const rejected = sheet([next, child, base])
  rejected.submit({ id: 'a', answer: '暂不提供' })
  expect(rejected.state()).toMatchObject({ done: true, skipped: [next, child] })
  const uncertain = sheet([next, child, base])
  uncertain.submit({ id: 'a', answer: '暂不提供，待确认财务范围' })
  expect(uncertain.state().visible.map(row => row.id)).toEqual(['b'])
})

it('多选按完整选项判断分支，保留自填内容并规范换行', () => {
  const { state, submit } = sheet([child, { ...base, multiple: true }])
  expect(() => submit({ id: 'a', answer: '提供\n提供' })).toThrow()
  submit({ id: 'a', answer: ' 提供\r\n 仅限财务 ' })
  expect(state().answers).toEqual([{ id: 'a', answer: '提供\n仅限财务' }])
  expect(state().visible.map(row => row.id)).toEqual(['b'])
})

it('拒绝缺题、错序、空答复、重复及过期提交，隔离其他题单的历史', () => {
  const { state, submit, session } = sheet([base, other, child])
  const a = { id: 'a', answer: '提供' }
  const c = { id: 'c', answer: '财务' }
  session.messages.push({ ...msg, id: 'old', type: 'human', answerTo: 'previous', answers: [a] })
  expect(state().answers).toEqual([])
  for (const batch of [[a], [c, a], [a, a], [a, { ...c, answer: ' ' }], [a, c, a]])
    expect(() => submit(...batch)).toThrow()
  submit(a, c)
  expect(() => submit(a, c)).toThrow()
  expect(state().visible.map(row => row.id)).toEqual(['b'])
})

it('异常历史不会触发递归死循环或自动通过门禁', () => {
  for (const rows of [[child], [{ ...base, dependsOn: ['b'] }, child]]) {
    const { state, submit } = sheet(rows)
    expect(state()).toMatchObject({ done: false, visible: [] })
    expect(() => submit({ id: 'a', answer: '提供' })).toThrow()
  }
})
