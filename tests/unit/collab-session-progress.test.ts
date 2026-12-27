import { expect, it } from 'vitest'
import { sessionAttention, sessionProgress } from '@/lib/collab/session-progress'
import { conclude, message as record, pause, reply } from '@/lib/collab/relay'
import { blockVerification, verificationReply } from '@/lib/collab/verification-gate'
import { VerificationBlock } from '@/lib/collab/verification-block'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

function session(): CollabSession {
  return {
    id: 's', name: '会话', requirementId: 1, requirementKey: 'RM-1', workflowId: 3,
    stageIndex: 0, status: 'running', messages: [], docs: [], comments: [], assets: [], updatedAt: '', revision: 1,
    workflowSnapshot: { version: 'v', name: '会审', skipped: [], skippedIds: [], cloud: false, targetDigest: '',
      risk: { level: 1, reasons: [], multi: false, policy: {} } },
    stages: [
      { id: 'start', title: '提案', slot: 'custom', actorId: 2, inputs: [] },
      { id: 'left', title: '风险', slot: 'custom', actorId: 3, inputs: ['start'], wave: 1 },
      { id: 'right', title: '试算', slot: 'custom', actorId: 4, inputs: ['start'], wave: 1 },
      { id: 'finish', title: '定稿', slot: 'custom', actorId: 2, inputs: ['left', 'right'], approverId: 1 },
    ],
  }
}

function message(index: number, id: string, fields: Partial<CollabMessage> = {}): CollabMessage {
  return { id, stageIndex: index, type: 'summary', actorId: session().stages[index].actorId,
    text: id, createdAt: '2026-12-01T12:00:00Z', ...fields }
}

it('以实际门禁及转交后的负责人为准，取消咨询不会覆盖待确认事项', () => {
  const s = session()
  s.status = 'blocked'
  s.gate = { id: 'question', ownerActorId: 1, kind: 'question', reason: '核对范围' }
  s.messages = [
    message(0, 'question', { type: 'question' }),
    message(2, 'cancel', { type: 'failed', consultationId: 'consult', canceled: true }),
  ]
  const result = sessionProgress(s, 1)
  expect(result.pending).toMatchObject({ kind: 'decision', mine: true, anchor: 'question', reason: '核对范围' })
  expect(result.current).toMatchObject({ status: 'blocked', anchor: 'question', index: 0 })
  expect(result.ownerActorId).toBe(1)
  expect(sessionAttention(s, 2)?.mine).toBe(false)
  s.messages.shift()
  expect(sessionAttention(s, 1)).toMatchObject({ mine: true, anchor: undefined })
  expect(sessionProgress(s, 1).current?.anchor).toBeUndefined()
})

it('区分主线执行失败、咨询取消及批注失败', () => {
  const s = session()
  s.status = 'failed'
  s.messages = [
    message(0, 'failure', { type: 'failed' }),
    message(0, 'edit', { type: 'failed', commentIndex: 0 }),
    message(0, 'cancel', { type: 'failed', consultationId: 'consult', canceled: true }),
  ]
  expect(sessionAttention(s, 1)).toMatchObject({ kind: 'failed', anchor: 'failure', reason: 'failure', mine: false })
  s.messages.shift()
  expect(sessionAttention(s, 1)?.anchor).toBeUndefined()
})

it('保留并行候选及下一批节点，不将同批节点推断为全部已执行', () => {
  const s = session()
  expect(sessionProgress(s, 1).next.map(node => node.stage.id)).toEqual(['left', 'right'])
  s.stageIndex = 1
  s.messages = [message(0, 'start'), message(1, 'plan', { type: 'plan' })]
  const progress = sessionProgress(s, 1)
  expect(progress.nodes.map(node => node.status)).toEqual(['completed', 'running', 'parallel', 'pending'])
  expect(progress.current?.anchor).toBe('plan')
  expect(progress.next.map(node => node.stage.id)).toEqual(['finish'])
  s.stageIndex = 2
  s.messages.push(message(1, 'left'))
  expect(sessionProgress(s, 1).nodes.map(node => node.status)).toEqual(['completed', 'completed', 'running', 'pending'])
})

it('按实际退回记录定位来源和目标，保留兄弟分支且使旧审批失效', () => {
  const s = session()
  s.stageIndex = 1
  s.messages = [
    message(0, 'start'), message(1, 'left'), message(2, 'right'), message(3, 'finish'),
    message(3, 'reject', { type: 'human', actorId: 1, returnTo: 1 }),
  ]
  const progress = sessionProgress(s, 1)
  expect(progress.nodes.map(node => node.status)).toEqual(['completed', 'running', 'parallel', 'returned'])
  expect(progress.current?.anchor).toBe('reject')
  expect(progress.returns[0]).toMatchObject({ from: { index: 3 }, to: { index: 1 }, message: { id: 'reject' } })
  expect(progress.nodes[3].output).toBeUndefined()
  s.stageIndex = 3
  s.messages.push(message(1, 'revised'), message(3, 'new-draft'))
  s.status = 'blocked'
  s.gate = { id: 'approval', kind: 'question', ownerActorId: 1, reason: '审批', approval: true }
  expect(sessionProgress(s, 1).nodes.map(node => node.output?.id)).toEqual(['start', 'revised', 'right', 'new-draft'])
  expect(sessionProgress(s, 1).completion).toBeUndefined()
})

it('仅归档有效产物和明确审批，排除咨询、批注及普通聊天，并保留未核对项来源', () => {
  const s = session()
  s.stageIndex = 3
  s.status = 'completed'
  s.messages = [
    message(0, 'start', { docId: 'p1', unverifiedItems: ['灰度'] }),
    message(1, 'left', { unverifiedItems: ['灰度', '重试'] }),
    message(2, 'right'), message(3, 'finish'),
    message(3, 'approved', { type: 'human', actorId: 1, approvedNodeId: 'finish' }),
    message(3, 'chat', { type: 'human' }),
    message(3, 'ask', { consultationId: 'consult', unverifiedItems: ['其他'] }),
    message(3, 'edit', { commentIndex: 0, unverifiedItems: ['批注'] }),
  ]
  s.docs = [{ id: 'p1', version: 1, kind: 'plan', actorId: 2, title: '方案', summary: '', markdown: '', createdAt: '' }]
  const progress = sessionProgress(s, 1)
  expect(progress.current).toBeUndefined()
  expect(progress.ownerActorId).toBeUndefined()
  expect(progress.next).toEqual([])
  expect(progress.completion?.outputs.map(item => item.id)).toEqual(['start', 'left', 'right', 'finish'])
  expect(progress.completion?.approvals.map(item => item.id)).toEqual(['approved'])
  expect(progress.completion?.documents).toEqual(s.docs)
  expect(progress.completion?.unverifiedItems).toEqual(['灰度', '重试'])
  expect(progress.completion?.finishedAt).toBe(s.messages[4].createdAt)
  s.messages.splice(4, 1)
  expect(sessionProgress(s, 1).completion?.approvals).toEqual([])
  expect(sessionProgress(s, 1).completion?.finishedAt).toBeUndefined()
})

it('缺少阶段或完成证据时不补造负责人、结论或完成时间', () => {
  const s = session()
  s.stageIndex = 20
  expect(sessionProgress(s, 1).nodes.every(node => node.status === 'unknown')).toBe(true)
  expect(sessionProgress(s, 1).ownerActorId).toBeUndefined()
  s.status = 'completed'
  s.stageIndex = 0
  expect(sessionProgress(s, 1).completion).toMatchObject({ outputs: [], approvals: [], finishedAt: undefined })
  expect(sessionProgress(s, 1).nodes.at(-1)?.status).toBe('unknown')
})

it('旧快照保留确切的人工交付，普通聊天及题单答复没有节点通过含义', () => {
  const s = session()
  s.workflowSnapshot = undefined
  s.stages = [{ title: '确认', slot: 'review', actorId: 2 }]
  s.status = 'completed'
  s.messages = [message(0, 'chat', { type: 'human' })]
  expect(sessionProgress(s, 1).completion?.outputs).toEqual([])
  s.messages = [message(0, 'question', { type: 'question' }), message(0, 'answer', { type: 'human', answerTo: 'question' })]
  expect(sessionProgress(s, 1).completion?.outputs).toEqual([])
  s.messages[1] = message(0, 'confirm', { type: 'human' })
  expect(sessionProgress(s, 1).completion?.outputs).toEqual([s.messages[1]])
  expect(sessionProgress(s, 1).completion?.approvals).toEqual([])
})

it('报告依据变化或明确待重测时，归档只保留有效文档', () => {
  const s = session()
  s.status = 'completed'
  s.stageIndex = 1
  s.stages = s.stages.slice(0, 2)
  s.messages = [message(0, 'plan', { docId: 'p' }), message(1, 'report', { docId: 'r' })]
  const doc = { version: 1, actorId: 2, summary: '', markdown: '', createdAt: '' }
  s.docs = [
    { ...doc, id: 'p', title: '方案', kind: 'plan' },
    { ...doc, id: 'r', title: '报告', kind: 'report', actorId: 3, planDocId: 'old' },
  ]
  expect(sessionProgress(s, 1).completion?.documents).toEqual([s.docs[0]])
  s.docs[1].planDocId = 'p'
  expect(sessionProgress(s, 1).completion?.documents).toEqual(s.docs)
  s.docs[1].retestRequired = true
  expect(sessionProgress(s, 1).completion?.documents).toEqual([s.docs[0]])
})

const reviewer: TeamActor = { id: 1, teamId: 1, kind: 'human', enabled: true, displayName: '验收人' }
const requirement: Requirement = {
  id: 1, acceptance: '正确显示结果', revision: 2, projects: [], title: '核对结果', productActorId: 1,
  versionId: 1, key: 'RM-1', parentId: 0, category: '', direction: '', state: 'todo', priority: 'normal',
  assignee: '', labels: [], sortOrder: 0, squadId: 0, workflowId: 3, background: '', implementation: '',
  scope: '', sourceUrl: '', updatedAt: '', latestLog: '',
}

it('用接力引擎生成终局验收，咨询取消不影响确认记录和完成时间', () => {
  const s = session()
  s.stages = [
    { id: 'test', title: '测试', slot: 'tester', actorId: 2, inputs: [] },
    { id: 'review', title: '验收', slot: 'review', actorId: 1, inputs: ['test'] },
  ]
  const tested = conclude(s, requirement, { summary: '核验结果', unverifiedItems: ['存在待核对项'] }, 1)
  const gate = pause(tested, 1, 1, 'acceptance', '请核对验收报告')
  const canceled = record(gate, 2, 'failed', '已取消协作执行', { consultationId: 'ask', canceled: true, stageIndex: 0 })
  const done = reply(canceled, 1, '验收通过', 'accept', false, [reviewer], requirement)
  expect(done.stageIndex).toBe(done.stages.length - 1)
  const progress = sessionProgress(done, 1)
  expect(progress.completion?.outputs).toEqual([tested.messages[0], done.messages.at(-1)])
  expect(progress.completion?.documents).toEqual(tested.docs)
  expect(progress.completion?.finishedAt).toBe(done.messages.at(-1)?.createdAt)
  expect(progress.completion?.approvals).toEqual([])
})

it('人工补证后保留自动验证未完成时生成的报告和人工核验记录', () => {
  const s = session()
  s.stages = [
    { id: 'test', title: '测试', slot: 'tester', actorId: 2, inputs: [] },
    { id: 'review', title: '验收', slot: 'review', actorId: 1, inputs: ['test'] },
  ]
  const blocked = blockVerification(s, requirement, new VerificationBlock('manual', '需人工核对'), 1)
  const verified = verificationReply(blocked, requirement, 1, '手工记录', 'manualEvidence')
  const gate = pause(verified, 1, 1, 'acceptance', '请核对验收报告')
  const done = reply(gate, 1, '验收通过', 'accept', false, [reviewer], requirement)
  const progress = sessionProgress(done, 1)
  expect(progress.completion?.outputs).toEqual([verified.messages.at(-1), done.messages.at(-1)])
  expect(progress.completion?.documents).toEqual(blocked.docs)
  expect(progress.completion?.approvals).toEqual([])
})

it('验收中插入真人沟通后仍定位最终确认，排除沟通消息和失效门禁', () => {
  const s = session()
  s.stages = [{ id: 'review', title: '验收', slot: 'review', actorId: reviewer.id, inputs: [] }]
  const actors = [reviewer, { ...reviewer, id: 8, displayName: '产品' }]
  const gate = pause(s, reviewer.id, reviewer.id, 'acceptance', '核对验收报告')
  const discussed = reply(gate, reviewer.id, '@产品 确认上线时间', undefined, false, actors, requirement)
  expect(discussed.gate).toEqual(gate.gate)
  const done = reply(discussed, reviewer.id, '验收通过', 'accept', false, actors, requirement)
  const result = sessionProgress(done, reviewer.id)
  expect(result.completion?.outputs).toEqual([done.messages.at(-1)])
  expect(result.completion?.finishedAt).toBe(done.messages.at(-1)?.createdAt)
  expect(result.nodes[0].anchor).toBe(done.messages.at(-1)?.id)
  const reset = record(gate, reviewer.id, 'human', '重新核对', { returnTo: 0 })
  const invalid = { ...done, messages: [...reset.messages, discussed.messages.at(-1)!, done.messages.at(-1)!] }
  expect(sessionProgress(invalid, reviewer.id).completion?.outputs).toEqual([])
})

it('无文档或独立审批的流程保留实际结果，缺少未核对项字段时保留未知状态', () => {
  const s = session()
  s.stages = s.stages.slice(0, 1)
  const done = conclude(s, requirement, { summary: '建议调整范围', unverifiedItems: [] }, 1)
  expect(done).toMatchObject({ status: 'completed', stageIndex: 0 })
  const progress = sessionProgress(done, 1)
  expect(progress.completion?.outputs).toEqual(done.messages)
  expect(progress.completion?.documents).toEqual([])
  expect(progress.completion?.approvals).toEqual([])
  delete done.messages[0].unverifiedItems
  expect(sessionProgress(done, 1).completion?.outputs[0].unverifiedItems).toBeUndefined()
})
