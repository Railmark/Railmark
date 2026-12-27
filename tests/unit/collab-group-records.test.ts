import { expect, it } from 'vitest'
import { groupRecords, matchesRecord } from '@/lib/collab/group-records'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

function message(stageIndex: number, id: string, extra: Partial<CollabMessage> = {}): CollabMessage {
  return { id, actorId: stageIndex + 1, stageIndex, type: 'summary', text: id, createdAt: '', ...extra }
}

function session(...messages: CollabMessage[]): CollabSession {
  return {
    id: 's', name: '试跑', requirementId: 1, requirementKey: 'RM-1', workflowId: 1,
    stages: ['clarifier', 'spec_reviewer', 'coder', 'tester', 'sre'].map((slot, index) =>
      ({ slot, title: slot, actorId: index + 1 })),
    stageIndex: 3, status: 'running', messages, assets: [], comments: [], revision: 0, updatedAt: '',
    docs: [1, 2].map(version => ({
      version, id: 'd' + version, kind: 'requirement', title: '需求页', actorId: 1,
      summary: '', createdAt: '', markdown: '',
    })),
  }
}

it('按题卡归档答复，保留文档版本和来源，支持搜索未核对项及答复内容', () => {
  const question = message(0, 'q', { type: 'question', questions: [{ id: 'Q1', question: '退款范围' }] })
  const reply = message(0, 'a', { type: 'human', answerTo: 'q', answers: [{ id: 'Q1', answer: '仅国内' }] })
  const [round] = groupRecords(session(message(0, 'draft', { docId: 'd1' }), question, reply,
    message(1, 'r', { reviewedDocId: 'd1' }), message(2, 'c', { unverifiedItems: ['灰度'] })))
  const [host, review, coder] = round.records
  expect(host.messages.map(item => item.id)).toEqual(['draft', 'q', 'a'])
  expect(review.documents.map(item => item.version)).toEqual([1])
  expect(review.status).toBe('评审通过')
  expect(matchesRecord(host, '仅国内', String)).toBe(true)
  expect(matchesRecord(host, '退款范围', String)).toBe(true)
  expect(matchesRecord(host, '需求页 v2', String)).toBe(false)
  expect(matchesRecord(coder, '灰度', String)).toBe(true)
})

it('评审摘要、咨询与批注均不能代替明确的评审通过记录', () => {
  const [round] = groupRecords(session(message(1, '通过'),
    message(1, '咨询', { consultationId: 'consult', reviewedDocId: 'd1' }),
    message(1, '批注', { commentIndex: 0, reviewedDocId: 'd1' }),
    message(2, 'coding')))
  expect(round.records.map(record => record.status)).toEqual(['未见通过记录', '咨询记录', '未见通过记录', '阶段记录'])
})

it('按退回分轮，单独保留旧评审与新一轮失败状态', () => {
  const rounds = groupRecords(session(message(1, 'ok', { reviewedDocId: 'd1' }),
    message(3, 'return', { type: 'human', returnTo: 1 }),
    message(1, 'objection', { type: 'failed' })))
  expect(rounds.map(round => round.records.map(record => record.status))).toEqual([
    ['评审通过', '已退回'], ['执行失败'],
  ])
})

it('保留人工裁定与待确认状态，咨询不影响主线', () => {
  const s = session(message(1, 'objection'), message(1, 'decision', { type: 'human', reviewedDocId: 'd1' }),
    message(3, 'question', { type: 'question' }), message(4, 'advice', { consultationId: 'consult' }))
  s.status = 'blocked'
  const [round] = groupRecords(s)
  expect(round.records.map(record => record.status)).toEqual(['人工裁定', '待确认', '咨询记录'])
})

it('题卡关联历史需求版本，咨询按受邀人合并，退回答复开启下一轮', () => {
  const rounds = groupRecords(session(
    message(1, 'q', { type: 'question', questionDocId: 'd1', questions: [{ id: 'Q1', question: '范围' }] }),
    message(4, 'p', { type: 'plan', consultationId: 'ask' }),
    message(4, 'c', { consultationId: 'ask' }),
    message(1, 'a', { type: 'human', answerTo: 'q', answers: [{ id: 'Q1', answer: '国内' }], returnTo: 0 }),
    message(0, 'next', { docId: 'd2' }),
  ))
  expect(rounds[0].records[0].documents.map(doc => doc.version)).toEqual([1])
  expect(rounds[0].records[1].messages.map(item => item.id)).toEqual(['p', 'c'])
  expect(rounds[1].records[0].documents.map(doc => doc.version)).toEqual([2])
})
