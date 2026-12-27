import { expect, it } from 'vitest'
import { decisionInputs, decisionsIn, prepareSheet, reviseAnswer } from '@/lib/collab/decision-history'
import { activeSummary, nodeInputs } from '@/lib/collab/flow-inputs'
import { reviewMessage, reviewRecords } from '@/lib/collab/node-output'
import { reviewScope } from '@/lib/collab/review-checks'
import { answerSheet, conclude, pause, reply } from '@/lib/collab/relay'
import { nodeDefaults } from '@/lib/collab/node-settings'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'

const req = { id: 1, title: '重试策略', acceptance: '明确重试规则', projects: [] } as unknown as Requirement
const outcome = { summary: '已经核对', unverifiedItems: [] }
const q = { id: 'q', question: '订单保留多久？', topic: 'order.retention', options: ['三天', '五天'] }

function start(): CollabSession {
  return {
    id: 'history', name: '核对', workflowId: 9, requirementId: 1, requirementKey: 'RM-1', stageIndex: 0,
    status: 'running', updatedAt: '', revision: 0, creatorActorId: 1, messages: [], docs: [], comments: [], assets: [],
    workflowSnapshot: { name: '专家', version: 'a'.repeat(64), targetDigest: 'b'.repeat(64), cloud: false,
      skipped: [], skippedIds: [], allowGuestBots: false, risk: { level: 2, reasons: [], multi: false,
        policy: { workflow: 'light', parallel: true, experts: [] } } },
    stages: [
      { id: 'a', slot: 'custom', actorId: 2, title: '草案', inputs: [], nodePolicy: { ...nodeDefaults('custom'), questions: true } },
      { id: 'b', slot: 'custom', actorId: 3, title: '评审', inputs: ['a'], rejectTo: 'a',
        nodePolicy: { ...nodeDefaults('custom'), review: true, questions: true } },
      { id: 'c', slot: 'custom', actorId: 4, title: '汇总', inputs: ['b'], nodePolicy: nodeDefaults('custom') },
    ],
  }
}

function answer(s: CollabSession, value: string) {
  return answerSheet(s, req, 1, s.gate!.id, [{ id: 'q', answer: value }])
}

it('同义改写复用，未声明关联的并行节点与相反问题保持独立', () => {
  const s = answer(conclude(start(), req, { ...outcome, questions: [q] }, 1), '三天')
  const other = { ...q, id: 'other', question: '订单保存几天？' }
  expect(prepareSheet(s, [other])).toMatchObject({ pending: [], reused: ['other'] })
  const distinct = { ...other, question: '退款记录保留多久？' }
  expect(prepareSheet(s, [distinct]).pending).toHaveLength(1)
  expect(prepareSheet(s, [other, { ...other, id: 'next', question: '订单不保留多久？' }]).pending).toHaveLength(1)
  const fork = { ...s, stageIndex: 1 }
  fork.stages[1].inputs = []
  expect(prepareSheet(fork, [other]).pending).toEqual([expect.objectContaining({ id: 'other', prior: undefined })])
  expect(decisionInputs(fork, true)).toEqual([])
  expect(prepareSheet(start(), [q, other]).pending).toHaveLength(1)
})

it('历史修改使依赖回答失效，保留原话并使下游产物失效', () => {
  const child = { id: 'child', question: '三天后清除吗？', when: { id: 'q', option: '三天' } }
  let s = answer(conclude(start(), req, { ...outcome, questions: [q, child] }, 1), '三天')
  const original = s.messages.at(-1)!
  s = answerSheet(s, req, 1, s.gate!.id, [{ id: child.id, answer: '清除' }])
  s = conclude(s, req, { ...outcome, output: '保留三天后清除' }, 1)
  expect(() => reviseAnswer(s, 3, original.id, q.id, '五天')).toThrow()
  s = reviseAnswer(s, 1, original.id, q.id, '五天')
  expect(s.stageIndex).toBe(0)
  expect(decisionsIn(s).map(d => d.answer)).toEqual(['五天'])
  expect(original.answers?.[0].answer).toBe('三天')
  expect(activeSummary(s, 0)).toBeUndefined()
  expect(prepareSheet(s, [q, child])).toEqual({ pending: [], reused: ['q'], skipped: ['child'] })
  expect(() => reviseAnswer(s, 1, original.id, q.id, '三天')).toThrow()
})

it('选项与历史冲突要求真人确认，改答退回上游，重复答复不再提问', () => {
  let s = answer(conclude(start(), req, { ...outcome, questions: [q] }, 1), '三天')
  const cardId = s.messages.at(-1)!.answerTo!
  s = conclude(s, req, { ...outcome, output: '保留三天', decisions: [{ cardId, questionId: q.id, clause: '保留三天' }] }, 1)
  const conflict = { ...q, options: ['五天'] }
  s = conclude(s, req, { ...outcome, questions: [conflict] }, 1)
  expect(s.messages.at(-1)?.questions?.[0].prior?.cardId).toBe(cardId)
  s = answer(s, '五天')
  expect(s.stageIndex).toBe(0)
  expect(decisionsIn(s).map(r => r.answer)).toEqual(['五天'])
  expect(decisionInputs(s, true)[0].answers[0].answer).toBe('五天')
  s = conclude(s, req, { ...outcome, questions: [q] }, 1)
  expect(s.gate).toBeUndefined()
  expect(s.messages.at(-1)?.unverifiedItems?.[0]).toContain('待落实答复')
})

it('正式需求和验收条件必须分别核对，单纯正文回显不足', () => {
  let s = start()
  s.stages[0].slot = 'clarifier'
  s = answer(conclude(s, req, { ...outcome, questions: [q] }, 1), '三天')
  const row = { cardId: s.messages.at(-1)!.answerTo!, questionId: q.id, clause: '保留三天' }
  const response = { ...outcome, output: '保留三天', requirements: ['订单保留三天'], acceptance: ['三天后删除'], decisions: [row] }
  const missing = conclude(s, req, { ...response, unverifiedItems: [] }, 1)
  expect(missing.messages.at(-1)?.nodeOutput?.decisions).toEqual([])
  const linked = conclude(s, req, { ...response, unverifiedItems: [], acceptanceLinks: [{ ...row, clause: '三天后删除' }] }, 1)
  expect(linked.messages.at(-1)?.nodeOutput?.decisions[0].acceptance).toBe('三天后删除')
})

it('改版后逐项复核，复发重开并向汇总节点提供意见和历史', () => {
  let s = conclude(start(), req, { ...outcome, output: '限三次' }, 1)
  const inputId = s.messages.at(-1)!.id
  s = conclude(s, req, { ...outcome, findings: [{ inputId, quote: '限三次', text: '说明首次是否计入' }] }, 1)
  const id = reviewRecords(s)[0].finding.id
  const action = { id, action: 'close' as const, evidence: '已确认包括首次' }
  expect(() => reviewMessage(s, 1, action)).toThrow('解决依据')
  s = reviewMessage(s, 1, { ...action, basis: { inputId, quote: '限三次' } })
  s = pause(s, 4, 1, 'question', '修订')
  s.stages[2].rejectTo = 'a'
  s = reply(s, 1, '请修订', 'reject', false, [])
  s = conclude(s, req, { ...outcome, output: '最多五次' }, 1)
  expect(reviewScope(s, nodeInputs(s, 1))[0]).toMatchObject({ added: ['最多五次'], removed: ['限三次'],
    findings: [{ id, status: 'close', affected: true }] })
  const check = { findingId: id, quote: '最多五次', status: 'recurred', evidence: '新版遗漏首次限制' }
  expect(() => conclude(s, req, { ...outcome, rechecks: [{ ...check, quote: '限三次' }] }, 1)).toThrow('当前版本')
  const skipped = conclude(s, req, { ...outcome, passed: true, unverifiedItems: [] }, 1)
  expect(skipped.messages.at(-1)?.unverifiedItems?.[0]).toContain('待复核')
  s = conclude(s, req, { ...outcome, rechecks: [check] }, 1)
  expect(reviewRecords(s)[0].status).toBe('open')
  expect(nodeInputs(s, 2)[0].reviews?.[0]).toMatchObject({ status: 'open', history: [{ action: 'close' }],
    rechecks: [{ status: 'recurred', evidence: check.evidence }] })
})

it('原条款绑定改答后自动修订，同组其他答复继续指向新条款，缺少新验收凭据时阻断', () => {
  let s = start()
  s.stages[0].slot = 'clarifier'
  s = answer(conclude(s, req, { ...outcome, questions: [q] }, 1), '三天')
  const reply = s.messages.at(-1)!
  const output = (answer: string) => {
    const row = { cardId: reply.answerTo!, questionId: q.id, clause: answer }
    return { ...outcome, unverifiedItems: [], requirements: ['保留' + answer], acceptance: [answer + '后清理'],
      decisions: [row], acceptanceLinks: [row] }
  }
  s = conclude(s, req, output('三天'), 1)
  s = reviseAnswer(s, 1, reply.id, q.id, '五天')
  expect(() => conclude(s, req, { ...output('五天'), acceptanceLinks: [] }, 1)).toThrow('修订原需求条款')
  const next = conclude(s, req, output('五天'), 1)
  expect(next.docs.at(-1)?.baseline).toMatchObject([
    { text: req.title }, { text: '保留三天', revisedBy: 'R3' }, { text: '保留五天', revisedBy: '', origin: '修正 R2' },
  ])
})
