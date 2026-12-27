import { expect, it } from 'vitest'
import { runningFlowData } from '@/components/workspace/collab/running-flow-data'
import type { CollabSession } from '@/lib/collab/types'

function session(): CollabSession {
  return {
    id: 'flow', name: '会话', requirementKey: 'RM-1', requirementId: 1, workflowId: 1,
    stageIndex: 1, status: 'blocked', revision: 1, updatedAt: '', comments: [], docs: [], assets: [],
    gate: { id: 'q', kind: 'question', reason: '核对', ownerActorId: 8 },
    stages: [
      { title: '提案', slot: 'custom', actorId: 1 },
      { title: '确认', slot: 'custom', actorId: 2 },
      { title: '发布', slot: 'custom', actorId: 3, wave: 1 },
      { title: '监控', slot: 'custom', actorId: 4, wave: 1 },
    ],
    messages: [
      { id: 'proposal', actorId: 1, stageIndex: 0, type: 'summary', text: '提案内容', createdAt: '' },
      { id: 'q', actorId: 2, stageIndex: 1, type: 'question', text: '确认', createdAt: '',
        questions: [{ id: 'a', question: '范围' }, { id: 'b', question: '时间', dependsOn: ['a'] }] },
    ],
  }
}

it('以门禁负责人及当前未回答的题目展示进度，保留并行后继及已完成节点定位', () => {
  const s = session()
  const data = runningFlowData(s, 8)
  expect(data.current).toMatchObject({ actorId: 8, label: '等你回答', detail: '范围', anchor: 'q', question: true })
  expect(data.nodes[0]).toMatchObject({ label: '已完成', anchor: 'proposal', detail: '提案内容' })
  expect(data.next).toBe('发布、监控')
  s.messages.push({ id: 'answer', actorId: 8, stageIndex: 1, type: 'human', answerTo: 'q', text: '', createdAt: '',
    answers: [{ id: 'a', answer: '全部' }] })
  expect(runningFlowData(s, 2).current).toMatchObject({ label: '等待回答', detail: '时间' })
})

it('退回后当前节点及修订定位跟随会话记录，缺失节点时不虚构进度', () => {
  const s = session()
  s.status = 'running'
  s.stageIndex = 0
  s.gate = undefined
  s.messages.push({ id: 'return', actorId: 8, stageIndex: 1, returnTo: 0, type: 'human', text: '修订', createdAt: '' })
  const data = runningFlowData(s, 8)
  expect(data.current).toMatchObject({ actorId: 1, anchor: 'return', question: false })
  expect(data.revision?.message.id).toBe('return')
  expect(data.nodes[1].label).toBe('已退回')
  s.stageIndex = 10
  expect(runningFlowData(s, 8)).toMatchObject({ current: undefined, ownerActorId: undefined, focus: undefined })
})
