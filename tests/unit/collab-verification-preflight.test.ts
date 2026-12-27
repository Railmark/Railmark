import { expect, it } from 'vitest'
import { blockVerification, verificationPreflight, verificationReply } from '@/lib/collab/verification-gate'
import { VerificationBlock } from '@/lib/collab/verification-block'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import { assess } from '@/lib/orchestration/risk'
import { compileFlow } from '@/lib/collab/flow-plan'
import { nodeInputs } from '@/lib/collab/flow-inputs'
import { message } from '@/lib/collab/relay'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'

const req = { id: 1, acceptance: '按时到账', revision: 1, projects: [{}, {}] } as Requirement
const evidence = '[1] 截图\n[2] 日志'
const session: CollabSession = {
  id: 'test', name: '到账', workflowId: 1, requirementId: 1, requirementKey: 'RM-1', revision: 1,
  updatedAt: '', status: 'running', stageIndex: 1, messages: [], docs: [], comments: [], assets: [],
  workflowSnapshot: { version: '1', name: '核验', skipped: [], skippedIds: [], risk: assess(req), targetDigest: '', cloud: false },
  stages: [
    { id: 'plan', slot: 'planner', title: '调整结算方案', actorId: 1 },
    { id: 'test', slot: 'tester', title: '回归', actorId: 2, rejectTo: 'plan' },
    { id: 'review', slot: 'review', title: '验收', actorId: 3 },
  ],
}
const blocked = (status: 'manual' | 'failed' = 'manual') =>
  blockVerification(session, req, new VerificationBlock(status, '待核验'), 3)

it('编排后的下游 Bot 需要测试产物时，人工补证不能代替测试节点的输出', () => {
  const requirement = { ...req, productActorId: 3, projects: [] }
  const actors: TeamActor[] = [
    { id: 3, teamId: 1, kind: 'human', displayName: '产品', enabled: true, role: 'owner' },
    { id: 2, teamId: 1, kind: 'bot', displayName: '测试', enabled: true, botConfig: { slotKey: 'tester' } },
    { id: 4, teamId: 1, kind: 'bot', displayName: '专家', enabled: true, botRole: 'custom' },
  ]
  const flow: TeamWorkflow = {
    id: 1, teamId: 1, enabled: true, isDefault: true, name: '测试后复核', description: '',
    nodes: ['start', 'test', 'expert'].map((id, i) => ({
      id, position: { x: 0, y: 0 }, data: { title: id, kind: i ? 'bot' : 'trigger', botActorId: [3, 2, 4][i] },
    })),
    edges: [{ id: 'first', source: 'start', target: 'test' }, { id: 'second', source: 'test', target: 'expert' }],
  }
  const preview = compileFlow({ teamId: 1, actors, workflows: [flow], squads: [], cloud: false, requirement }, flow, 3)
  const stageIndex = preview.stages.findIndex(stage => stage.slot === 'tester')
  const s = blockVerification({ ...session, ...preview, stageIndex }, requirement, new VerificationBlock('manual', '待核验'), 3)
  expect(s.stages.slice(stageIndex + 1).map(stage => stage.slot)).toEqual(['custom', 'review'])
  expect(() => nodeInputs(s, stageIndex + 1)).toThrow('缺少工作流指定产物 · test')
  const check = verificationPreflight(s, 3, '截图', requirement, 0, false, actors)
  expect(check.manualEvidence.error).toContain('重新验证')
  expect(() => verificationReply(s, requirement, 3, '截图', 'manualEvidence', actors)).toThrow(check.manualEvidence.error!)
  const human = actors.map(actor => actor.id === 4 ? { ...actor, kind: 'human' as const } : actor)
  expect(verificationReply(s, requirement, 3, '截图', 'manualEvidence', human).stageIndex).toBe(stageIndex + 1)
  const withOutput = message(s, 2, 'summary', '测试节点产物')
  const next = verificationReply(withOutput, requirement, 3, '截图', 'manualEvidence', actors)
  expect(nodeInputs(next, next.stageIndex)[0].text).toBe('测试节点产物')
  const direct = { ...s, stages: [...s.stages.slice(0, stageIndex + 1), { ...s.stages.at(-1)!, inputs: ['test'] }] }
  expect(verificationPreflight(direct, 3, '截图', requirement).manualEvidence.error).toBeUndefined()
  const independent = { ...s, stages: s.stages.map(stage => stage.id === 'expert' ? { ...stage, inputs: [] } : stage) }
  expect(verificationPreflight(independent, 3, '截图', requirement).manualEvidence.error).toBeUndefined()
})

it('没有研发节点也能按编排退回自定义节点，第三次退回后锁定该路径', () => {
  const s = blocked('failed')
  const check = verificationPreflight(s, 3, '', req)
  expect(check.returnCode).toEqual({ index: 0, error: undefined })
  expect(s.stages[check.returnCode.index].title).toBe('调整结算方案')
  const next = verificationReply(s, req, 3, '修改方案', 'returnCode')
  expect(next.stageIndex).toBe(check.returnCode.index)
  const messages = Array.from({ length: 3 }, (_, i) => ({ ...next.messages.at(-1)!, id: String(i) }))
  const limited = { ...s, messages: [...messages, ...s.messages] }
  const limit = verificationPreflight(limited, 3, '', req)
  expect(limit.returnCode.error).toContain('三次')
  expect(limit.retry.error).toBeUndefined()
  expect(() => verificationReply(limited, req, 3, '修改方案', 'returnCode')).toThrow(limit.returnCode.error!)
})

it('已编排的流程缺少有效目标时禁止退回，旧流程回到最近的研发节点', () => {
  const s = blocked()
  for (const rejectTo of [undefined, 'missing', 'test', 'review']) {
    const stages = [{ ...s.stages[0], slot: 'coder' }, { ...s.stages[1], rejectTo }, s.stages[2]]
    const current = { ...s, stages }
    expect(verificationPreflight(current, 3, evidence, req).returnCode.error).toContain('未配置')
    expect(verificationPreflight({ ...current, workflowSnapshot: undefined }, 3, evidence, req).returnCode.index).toBe(0)
  }
  expect(verificationPreflight({ ...s, workflowSnapshot: undefined }, 3, evidence, req).returnCode.error).toContain('缺少研发')
})

it('仅允许当前责任人对最新报告逐仓补证，仍须保留后续人工验收', () => {
  const s = blocked()
  const check = verificationPreflight(s, 3, evidence, req)
  expect(check.manualEvidence.error).toBeUndefined()
  expect(verificationReply(s, req, 3, evidence, 'manualEvidence').stageIndex).toBe(check.manualEvidence.index)
  const approver = { ...s, stages: [s.stages[0], { ...s.stages[1], approverId: 8 }, s.stages[2]] }
  expect(verificationPreflight(approver, 3, evidence, req).manualEvidence.error).toContain('成员 #8')
  expect(verificationPreflight(s, 4, evidence, req).retry.error).toContain('当前责任人')
  expect(verificationPreflight(s, 3, '[1] 截图', req).manualEvidence.error).toBeDefined()
  for (const invalid of [blocked('failed'), { ...s, docs: [] }, { ...s, stages: s.stages.slice(0, 2) }]) {
    const reason = verificationPreflight(invalid, 3, evidence, req).manualEvidence.error
    expect(reason).toBeDefined()
    expect(() => verificationReply(invalid, req, 3, evidence, 'manualEvidence')).toThrow(reason!)
  }
})

it('验收标准变更优先回到需求澄清，缺少澄清和确认节点时锁定重试和退回', () => {
  const s = blocked()
  const changed = { ...req, acceptance: '当日到账' }
  const base = { ...s, docs: [...s.docs, { ...s.docs[0], kind: 'requirement' as const, acceptance: [req.acceptance] }] }
  const missing = verificationPreflight(base, 3, evidence, changed)
  expect(missing.retry.error).toContain('确认新版需求')
  expect(missing.returnCode.error).toBe(missing.retry.error)
  expect(missing.manualEvidence.error).toBeDefined()
  expect(verificationPreflight(base, 3, evidence, changed, 2, false).manualEvidence.error).toBeDefined()
  const current = { ...base, stages: [{ ...base.stages[0], slot: 'clarifier' }, ...base.stages.slice(1)] }
  const check = verificationPreflight(current, 3, evidence, changed)
  expect(check.baseline).toBe(true)
  for (const action of ['retry', 'returnCode'] as const) {
    expect(check[action].error).toBeUndefined()
    expect(verificationReply(current, changed, 3, evidence, action).stageIndex).toBe(check[action].index)
  }
})

it('交付依据变更时重试须回到研发，非研发退回路径仍可用于主动退回', () => {
  const s = blocked()
  const current = { ...s, stages: [{ ...s.stages[0], slot: 'coder' }, ...s.stages.slice(1)] }
  const changed = { ...req, revision: 2 }
  const check = verificationPreflight(current, 3, evidence, changed)
  expect(check.rebuild).toBe(true)
  expect(check.manualEvidence.error).toBeDefined()
  expect(verificationPreflight(current, 3, evidence, changed, 2, false).manualEvidence.error).toBeDefined()
  expect(verificationReply(current, changed, 3, '', 'retry').stageIndex).toBe(check.retry.index)
  const other = { ...s, stages: [s.stages[0], { ...s.stages[0], slot: 'coder', id: 'code' }, ...s.stages.slice(1)], stageIndex: 2 }
  const route = verificationPreflight(other, 3, evidence, changed)
  expect(route.retry.error).toContain('重新交付')
  expect(route.returnCode.error).toBeUndefined()
})
