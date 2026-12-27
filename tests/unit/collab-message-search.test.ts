import { expect, it } from 'vitest'
import { searchMessages, searchResults } from '@/lib/collab/message-search'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

const createdAt = new Date(2026, 11, 27, 23, 59).toISOString()
const card: CollabMessage = {
  id: 'card', actorId: 1, stageIndex: 0, type: 'question', createdAt, text: '请按题单补充确认，答完后继续。',
  questions: [
    { id: 'first', question: '首次失败是否计入上限？', why: '确认重试口径', options: ['计入', '另算'] },
    { id: 'child', question: '后续次数？', options: ['额外两次'], when: { id: 'first', option: '计入' } },
    { id: 'method', question: '退款方式？', options: ['原路退回'] },
  ],
}
const session: CollabSession = {
  id: 'room', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1,
  revision: 1, updatedAt: createdAt, status: 'blocked', stageIndex: 0,
  stages: [{ slot: 'clarifier', actorId: 1, title: '澄清' }],
  gate: { id: card.id, kind: 'question', ownerActorId: 2, reason: card.text },
  messages: [card], docs: [], assets: [], comments: [],
}

it('从可见题干、说明和候选项提取命中内容，隐藏模板和未展开的问题', () => {
  for (const [keyword, preview] of [
    ['首次失败', '首次失败是否计入上限？'], ['重试口径', '确认重试口径'], ['另算', '另算'],
  ]) {
    expect(searchResults(session, [card], { keyword })).toEqual([{ message: card, preview }])
  }
  for (const keyword of ['请按题单', '后续次数', '额外两次']) {
    expect(searchMessages(session, [card], { keyword })).toEqual([])
  }
  expect(searchResults(session, [card], { actor: '1' })[0].preview).toBe('首次失败是否计入上限？')
  expect(searchResults(session, [card], { keyword: '首次失败' }, true)).toEqual([])
  expect(searchMessages(session, [{ ...card, questionDocId: 'old' }], { keyword: '首次失败' })).toEqual([])
})

it('新旧咨询取消记录均可用可见状态搜索，主流程错误仍按原文检索', () => {
  const old: CollabMessage = { id: 'old', type: 'failed', consultationId: 'ask', actorId: 1, createdAt, text: '已取消协作执行' }
  const current = { ...old, id: 'new', canceled: true, text: '已取消' }
  const failure = { ...old, id: 'failure', consultationId: undefined }
  expect(searchResults(session, [old, current, failure], { keyword: '已取消咨询' })).toEqual([
    { message: current, preview: '已取消咨询' }, { message: old, preview: '已取消咨询' },
  ])
  expect(searchMessages(session, [old, failure], { keyword: '已取消协作执行' })).toEqual([failure])
})

it('按已提交答复更新选项可见性，排除已经收起或不适用的候选项', () => {
  const reply: CollabMessage = {
    id: 'reply', actorId: 2, type: 'human', createdAt, text: '已提交', answerTo: card.id,
    answers: [{ id: 'first', answer: '另算' }, { id: 'method', answer: '人工退款' }],
  }
  const answered = { ...session, messages: [card, reply] }
  expect(searchResults(answered, [card], { keyword: '人工退款' })).toEqual([{ message: card, preview: '人工退款' }])
  expect(searchResults(answered, [reply], { keyword: '人工退款' })).toEqual([{ message: reply, preview: '人工退款' }])
  for (const keyword of ['原路退回', '额外两次']) {
    expect(searchMessages(answered, [card], { keyword })).toEqual([])
  }
  const next = { ...answered, messages: [card, { ...reply, answers: [{ id: 'first', answer: '计入' }] }] }
  expect(searchResults(next, [card], { keyword: '额外两次' })).toEqual([{ message: card, preview: '额外两次' }])
})

it('转交确认后，历史题卡可搜所有题干和说明，但不含收起的选项', () => {
  const history = { ...session, gate: { ...session.gate!, id: 'transfer' } }
  for (const keyword of ['后续次数', '确认重试口径']) {
    expect(searchMessages(history, [card], { keyword })).toEqual([card])
  }
  for (const keyword of ['额外两次', '另算', '原路退回']) {
    expect(searchMessages(history, [card], { keyword })).toEqual([])
  }
})

it('重新确认时按当前题卡的日期和作者匹配可见的历史答复', () => {
  const reply: CollabMessage = {
    id: 'old-reply', actorId: 2, type: 'human', text: '人工核验', answerTo: 'old-card',
    createdAt: new Date(2026, 11, 26).toISOString(),
    answers: [{ id: 'old-question', answer: '人工核验' }, { id: 'other', answer: '无关内容' }],
  }
  const prior = { cardId: 'old-card', questionId: 'old-question', answerId: reply.id }
  const current = { ...card, questions: [{ ...card.questions![0], prior }, ...card.questions!.slice(1)] }
  const messages = [reply, current]
  const state = { ...session, messages }
  const filter = { actor: '1', from: '2026-12-27', keyword: '人工核验' }
  expect(searchResults(state, messages, filter)).toEqual([{ message: current, preview: '人工核验' }])
  expect(searchResults(state, messages, filter, true)).toEqual([])
  expect(searchResults(state, messages, { ...filter, keyword: '无关内容' })).toEqual([])
})

it('未核对项沿用消息筛选和倒序，预览定位长文本后半段的关键词', () => {
  const summary: CollabMessage = {
    id: 'result', type: 'summary', actorId: 1, stageIndex: 0, createdAt, text: '已整理',
    unverifiedItems: ['待核实'.repeat(80) + 'AC1 未实测'],
  }
  const messages = [summary, { ...summary, id: 'next' }, { ...summary, id: 'hidden', type: 'plan' as const }]
  const filters = { keyword: ' ac1 ', stage: '0', actor: '1', from: '2026-12-27', until: '2026-12-27' }
  const rows = searchResults(session, messages, filters)
  expect(rows.map(row => row.message.id)).toEqual(['next', 'result'])
  expect(rows[0].preview).toContain('AC1 未实测')
  expect(rows[0].preview.length).toBeLessThan(120)
  for (const filter of [{ actor: '2' }, { stage: '1' }, { until: '2026-12-26' }, { from: '2026-12-28' }]) {
    expect(searchMessages(session, messages, { ...filters, ...filter })).toEqual([])
  }
})
