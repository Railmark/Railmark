import { expect, it } from 'vitest'
import { references } from '@/components/workspace/collab/mentions'
import { versionedReferences, referencedDoc } from '@/lib/collab/references'
import { traceRecords } from '@/lib/collab/trace'
import { sha256Hex } from '@/lib/orchestration/hash'
import type { Requirement } from '@/lib/mygo'
import type { CollabSession, CollabMessage, CollabDoc } from '@/lib/collab/types'

const req = { id: 1, revision: 1, acceptance: '三天后删除', title: '订单保留策略' } as Requirement
const msg = (id: string, stageIndex: number, fields: Partial<CollabMessage> = {}): CollabMessage =>
  ({ id, stageIndex, actorId: stageIndex + 2, type: 'summary', text: id, createdAt: '', ...fields })
const doc = (id: string, kind: CollabDoc['kind'], markdown: string): CollabDoc =>
  ({ id, kind, title: kind, version: 1, summary: '', markdown, actorId: 2, createdAt: '' })
const check = { target: 1, artifact: 'copy', revision: 1, digest: 'digest', base: 'base', owner: 3, status: 'passed' as const,
  runs: [{ command: 'node --test', status: 'passed' as const, exitCode: 0, passed: ['AC1'] }] }

function session(): CollabSession {
  return {
    id: 's', name: '', workflowId: 1, requirementId: 1, requirementKey: 'RM-1', stageIndex: 2,
    status: 'running', updatedAt: '', revision: 1, comments: [], assets: [],
    workflowSnapshot: { version: 'a', name: '', skipped: [], skippedIds: [], cloud: false, targetDigest: '',
      risk: { level: 1, reasons: [], multi: false, policy: {} } },
    stages: [
      { id: 'a', slot: 'clarifier', title: '需求', actorId: 2, inputs: [] },
      { id: 'b', slot: 'coder', title: '实现', actorId: 3, inputs: ['a'] },
      { id: 'c', slot: 'tester', title: '验证', actorId: 4, inputs: ['b'] },
    ],
    docs: [
      { ...doc('req', 'requirement', '| R1 | 保留三天 |\n| AC1 | 三天后删除 |'), sourceAcceptanceHash: sha256Hex(req.acceptance),
        baseline: [{ text: '保留三天', origin: '确认', revisedBy: '' }], acceptance: [req.acceptance] },
      { ...doc('report', 'report', '| AC1 | 三天后删除 | 通过 · AC1 |'), requirementDocId: 'req', requirementRevision: 1 },
    ],
    messages: [
      msg('card', 0, { type: 'question', questions: [{ id: 'q', question: '保留多久？' }] }),
      msg('answer', 0, { type: 'human', actorId: 1, answerTo: 'card', answers: [{ id: 'q', answer: '三天' }] }),
      msg('draft', 0, { docId: 'req', nodeOutput: { name: '需求', body: '草案', findings: [], inputs: [],
        decisions: [{ cardId: 'card', questionId: 'q', clause: '保留三天', acceptance: '三天后删除' }] } }),
      msg('code', 1, { delivery: { checks: [check], tasks: [{ id: 'T1', tags: ['AC1'], targets: [1], dependsOn: [], text: '清除订单' }] } }),
      msg('test', 2, { docId: 'report', delivery: { checks: [check] } }),
    ],
  }
}

it('历史版需求和报告使用独立定位，产物引用始终回到原消息', () => {
  const s = session()
  s.docs.push({ ...s.docs[0], id: 'new', version: 2 })
  const tokens = versionedReferences(s)
  const parts = references('@AC1@v1 @report/AC1@v1 @R1@v2 @output@4', tokens).filter(part => typeof part !== 'string')
  expect(parts.map(item => [item.doc?.id, item.anchor, item.messageId])).toEqual([
    ['req', 'AC1', undefined], ['report', 'AC1', undefined], ['new', 'R1', undefined], [undefined, undefined, 'code'],
  ])
  expect(referencedDoc(s, 'AC1@v9')).toBeUndefined()
  expect(references('@AC1@v9', [...tokens, { ...tokens[0], token: 'AC1' }])).toEqual(['@AC1@v9'])
})

it('从原答复核对需求、验收、任务、交付和指定版本的实测', () => {
  const s = session()
  const row = traceRecords(s, req).find(r => r.source.id === 'answer')!
  expect(row.baseline).toEqual([{ anchor: 'R1', text: '保留三天' }])
  expect(row.acceptance[0]).toMatchObject({ anchor: 'AC1', verified: true,
    tasks: [{ task: { id: 'T1' }, targets: [{ coderId: 'code', testerId: 'test', evidence: [check.runs[0]] }] }] })
  s.messages[4].delivery!.checks = [{ ...check, digest: 'stale' }]
  expect(traceRecords(s, req)[1].acceptance[0].verified).toBe(false)
  s.messages[4].delivery!.checks = [check]
  expect(traceRecords(s, { ...req, revision: 2 })[1].acceptance[0]).toMatchObject({ stale: true, verified: false })
  s.messages[2].nodeOutput!.decisions = []
  expect(traceRecords(s, req)[1].acceptance).toEqual([])
})

it('条款更新或退回使旧版证据失效，不能仅凭模型文字推断已实测', () => {
  const s = session()
  s.docs[0].baseline![0].revisedBy = 'R2'
  expect(traceRecords(s, req)[1].baseline).toEqual([])
  s.messages.push(msg('return', 2, { type: 'human', actorId: 1, returnTo: 1 }))
  const changed = traceRecords(s, req)[1].acceptance[0]
  expect(changed.stale).toBe(true)
  expect(changed.verified).toBe(false)
  expect(changed.tasks).toEqual([])
  expect(traceRecords(s)[0].acceptance[0].verified).toBe(false)
})

it('无仓库任务可追溯，不能认作实际交付或通过', () => {
  const s = session()
  s.messages[3].delivery!.tasks![0].targets = []
  s.messages[3].delivery!.checks = []
  const ac = traceRecords(s, req)[1].acceptance[0]
  expect(ac.tasks[0].task.id).toBe('T1')
  expect(ac.tasks[0].targets).toEqual([])
  expect(ac.verified).toBe(false)
})
