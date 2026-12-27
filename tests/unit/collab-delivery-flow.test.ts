import { actors, artifact, journal, mocks, req, request, session, target, workflow } from './collab-delivery-fixture'
import { afterEach, expect, it } from 'vitest'
import { cloudDelivery } from '@/lib/collab/cloud-delivery'
import { blockVerification, verificationReply } from '@/lib/collab/verification-gate'
import { VerificationBlock } from '@/lib/collab/verification-block'
import { riskAdvice } from '@/lib/collab/delivery-evidence'
import { compileFlow } from '@/lib/collab/flow-plan'
import { deliveryId } from '@/lib/orchestration/delivery'
import { message, pause, reply } from '@/lib/collab/relay'
import { nodeInputs } from '@/lib/collab/flow-inputs'
import { nodeDefaults } from '@/lib/collab/node-settings'
import type { CollabSession } from '@/lib/collab/types'
import { coderB, makeDelivery, owner } from './cloud-workflow-migration-fixtures'
import { appLocale, setAppLocale } from '@/lib/i18n'
import { prepareRun } from '@/lib/collab/delivery-run'
import { approvedCopies, type DeliveryContext } from '@/lib/collab/delivery-records'
import { deserializeCloudWorkflowRecord } from '@/lib/cloud/workflow-record-repository'

const initialLocale = appLocale
afterEach(() => setAppLocale(initialLocale))

function setup(multi = false) {
  const roster = [...actors, { ...owner, id: 9, userId: 'u9', displayName: '审批人' },
    { ...coderB, id: 5, botEngine: 'pi' as const, botConfig: { slotKey: 'coder' as const, modelOverride: 'pi-model' } },
    { ...coderB, id: 6, botRole: 'custom' as const, botConfig: {} },
    { ...coderB, id: 7, botConfig: { slotKey: 'contract' as const } }]
  const projects = multi ? [target, makeDelivery(43, 8, 'orders-web', 'frontend', 'manual')] : [target]
  const requirement = { ...req, projects }
  const ids = ['start', 'plan', 'code', 'expert', 'test']
  const flow = { ...workflow,
    nodes: ids.map((id, i) => ({ id, position: { x: 0, y: 0 },
      data: { title: id, kind: i ? 'bot' as const : 'trigger' as const, botActorId: [1, 4, 2, 6, 3][i] } })),
    edges: ids.slice(1).map((id, i) => ({ id, source: ids[i], target: id })),
  }
  const ctx = { teamId: 10, cloud: true, actors: roster, workflows: [flow], squads: [], requirement }
  const preview = compileFlow(ctx, flow, 1, {}, {
    approvals: { plan: 9, code: 9, expert: 9 }, targetActors: multi ? { [deliveryId(projects[1], true)]: 5 } : {},
  })
  const stages = preview.stages.map(stage => ({ ...stage, nodePolicy: nodeDefaults(stage.slot) }))
  mocks.team.mockReturnValue({ activeTeamId: 10, actors: roster, workflows: [], squads: [] })
  mocks.env.mockReturnValue({ ...mocks.env(), actors: roster, projects })
  let s: CollabSession = { ...session, ...preview, stages, messages: [], stageIndex: 0 }
  s = message(s, 1, 'human', '确认需求')
  function finish(current: CollabSession, id: string, actor: number) {
    const stageIndex = stages.findIndex(stage => stage.id === id)
    const summary = message({ ...current, stageIndex }, actor, 'summary', '本轮' + id)
    return message(summary, 9, 'human', '同意', { approvedNodeId: id })
  }
  s = finish(s, 'plan', 4)
  if (multi) {
    s = message({ ...s, stageIndex: 2 }, 7, 'summary', '契约')
    s = message(s, 1, 'human', 'page:number', { contractApproval: 'shared' })
  }
  const coding = { ...s, stageIndex: stages.findIndex(stage => stage.id === 'code') }
  const delivered = finish(coding, 'code', 2)
  const testing = { ...finish(delivered, 'expert', 6), stageIndex: stages.findIndex(stage => stage.id === 'test') }
  return { coding, testing, requirement, ctx, flow }
}

it('云端评审读取同一副本的差异摘要，自测和评审都不生成测试通过回执', async () => {
  const { coding, testing, requirement } = setup()
  const digest = 'c'.repeat(64)
  const check = { ...artifact, base: artifact.baseCommit, diffDigest: digest, status: 'passed', report: '通过', diff: '',
    runs: [{ command: 'node --test', exitCode: 0, status: 'passed', passed: ['AC1'] }] }
  mocks.verify.mockResolvedValueOnce(check)
  const self: DeliveryContext = { record: { checks: [] }, reviewTargets: [], patches: [] }
  await cloudDelivery(coding, requirement, request, undefined, [], self)
  expect(mocks.verify.mock.calls[0][0]).toMatchObject({ selfTest: true, artifact: artifact.artifact })
  expect(self.record.checks[0].runs?.[0].exitCode).toBe(0)
  const prior = testing.messages.filter(m => m.stageIndex! <= coding.stageIndex)
  const summary = prior.find(m => m.type === 'summary' && m.stageIndex === coding.stageIndex)!
  summary.delivery = self.record
  const index = coding.stageIndex + 1
  const stages = testing.stages.map((s, i) => i === index ? { ...s, nodePolicy: { ...nodeDefaults('custom'), review: true } } : s)
  const reviewing = { ...testing, stages, stageIndex: index, messages: prior }
  const review: DeliveryContext = { record: { checks: [] }, reviewTargets: [], patches: [], review: async () => 'ok' }
  mocks.verify.mockResolvedValueOnce({ ...check, status: 'manual', runs: undefined })
  await cloudDelivery(reviewing, requirement, { ...request, actorId: '6', stage: 'expert' }, undefined, [], review)
  approvedCopies(reviewing, review.record)
  expect(review.reviewTargets[0]).toMatchObject({ review: true, diffDigest: digest, artifact: artifact.artifact })
  expect(review.reply).toBe('ok')
  expect(deserializeCloudWorkflowRecord(journal, false).run?.log.some(e => e.kind === 'verify')).toBe(false)
})

it('交付流程在建群前拒绝测试前的人类执行节点独立审批', () => {
  const { ctx, flow } = setup()
  expect(() => compileFlow(ctx, flow, 1, {}, { bindings: { plan: 1 }, approvals: { plan: 9 } }))
    .toThrow('测试前需独立审批')
})

function humanFlow(beforeCoding: boolean) {
  const { ctx, flow } = setup()
  const order = beforeCoding ? ['start', 'plan', 'expert', 'code', 'test'] : ['start', 'plan', 'code', 'expert', 'test']
  const graph = { ...flow, edges: order.slice(1).map((id, i) => ({ id, source: order[i], target: id })) }
  const requirement = { ...ctx.requirement, revision: 2 }
  const context = { ...ctx, requirement, workflows: [graph] }
  const human = beforeCoding ? 1 : 9
  const preview = compileFlow(context, graph, 1, {}, { bindings: { expert: human } })
  const index = preview.stages.findIndex(stage => stage.id === 'expert')
  const coder = preview.stages.findIndex(stage => stage.slot === 'coder')
  const tester = preview.stages.findIndex(stage => stage.slot === 'tester')
  let s = message({ ...session, ...preview, messages: [], stageIndex: 0 }, 1, 'human', '确认需求')
  s = message({ ...s, stageIndex: 1 }, 4, 'summary', '方案')
  if (!beforeCoding) s = message({ ...s, stageIndex: coder }, 2, 'summary', '研发完成')
  s = pause({ ...s, stageIndex: index }, human, human, 'question', '提交结论')
  s = reply(s, human, '核对通过', 'accept', false, context.actors, requirement)
  return { context, graph, requirement, s, coder, tester, human }
}

it.each([true, false])('真人节点在本人操作下回放结论，保留签署身份 · 研发前 %s', async beforeCoding => {
  const { s, requirement, coder, tester, human } = humanFlow(beforeCoding)
  const coding = { ...s, stageIndex: coder, messages: s.messages.filter(m => m.stageIndex! < coder) }
  if (beforeCoding) {
    expect(prepareRun(coding, requirement).run.log.at(-1)?.origin).toBe('human')
    mocks.env.mockReturnValue({ ...mocks.env(), userId: 'u9' })
    await expect(cloudDelivery(coding, requirement, request)).rejects.toThrow('产品')
    expect(mocks.edit).not.toHaveBeenCalled()
    mocks.env.mockReturnValue({ ...mocks.env(), userId: 'u1' })
  }
  await cloudDelivery(coding, requirement, request)
  if (!beforeCoding) {
    const testing = { ...s, stageIndex: tester }
    const verify = { ...request, actorId: '3' }
    await expect(cloudDelivery(testing, requirement, verify)).rejects.toThrow('审批人')
    expect(mocks.verify).not.toHaveBeenCalled()
    mocks.env.mockReturnValue({ ...mocks.env(), userId: 'u9' })
    expect(prepareRun(testing, requirement, JSON.parse(journal).run).run.log.at(-1)?.origin).toBe('human')
    await cloudDelivery(testing, requirement, verify)
    expect(mocks.verify).toHaveBeenCalledOnce()
  }
  const run = JSON.parse(journal).run
  const record = run.log.find((entry: { step: { id: string } }) => entry.step.id === 'expert')
  expect(record).toMatchObject({ operatorId: human, kind: 'pass', by: beforeCoding ? '产品' : '审批人', text: '核对通过' })
  expect(record.approvedBy).toBeUndefined()
  expect(record.collabApproval).toBeUndefined()
  expect(run.log[0]).toMatchObject({ operatorId: 1, kind: 'freeze' })
})

it('拒绝过期、缺失、他人和普通对话的结论，保留有效旧群结论', async () => {
  setAppLocale('zh-CN')
  const { s, requirement, coder } = humanFlow(true)
  const last = s.messages.at(-1)!
  for (const messages of [s.messages.slice(0, -1), ...[
    { inputRevision: 1 }, { actorId: 9 }, { type: 'summary' as const }, { consultationId: 'discussion' },
  ].map(change => [...s.messages.slice(0, -1), { ...last, ...change }])]) {
    await expect(cloudDelivery({ ...s, stageIndex: coder, messages }, requirement, request)).rejects.toThrow()
  }
  expect(mocks.edit).not.toHaveBeenCalled()
  await cloudDelivery({ ...s, stageIndex: coder, messages: [...s.messages.slice(0, -1), { ...last, inputRevision: undefined }] },
    requirement, request)
  expect(mocks.edit).toHaveBeenCalledOnce()
})

it('预览限制只影响云端真实交付，研发前须与确认人一致，测试前的真人须同一人', () => {
  setAppLocale('zh-CN')
  const { context, graph } = humanFlow(true)
  const policy = { bindings: { expert: 9 } }
  expect(() => compileFlow(context, graph, 1, {}, policy)).toThrow('需求确认人')
  expect(() => compileFlow({ ...context, cloud: false }, graph, 1, {}, policy)).not.toThrow()
  expect(() => compileFlow({ ...context, requirement: { ...context.requirement, projects: [] } }, graph, 1, {}, policy)).not.toThrow()
  const post = humanFlow(false)
  const extra = { ...post.graph, nodes: [...post.graph.nodes, { ...post.graph.nodes[3], id: 'second' }],
    edges: [...post.graph.edges.slice(0, -1), { id: 'edge2', source: 'expert', target: 'second' },
      { id: 'edge3', source: 'second', target: 'test' }] }
  expect(() => compileFlow({ ...post.context, workflows: [extra] }, extra, 1, {}, { bindings: { expert: 9, second: 1 } }))
    .toThrow('同一人')
})

it('跨账号回放只引用已确认的摘要和审批，按编排顺序执行研发后的专家节点', async () => {
  const { coding, testing, requirement } = setup()
  await cloudDelivery(coding, requirement, request)
  const verify = { ...request, actorId: '3' }
  await cloudDelivery(testing, requirement, verify)
  const run = JSON.parse(journal).run
  expect(run.plan.steps.every((step: object) => !('nodePolicy' in step))).toBe(true)
  expect(run.log.map((entry: { step: { id: string } }) => entry.step.id)).toEqual(['freeze', 'plan', 'code', 'code', 'expert', 'test'])
  for (const entry of run.log.filter((entry: { kind: string }) => entry.kind === 'pass')) {
    expect(entry.operatorId).toBe(1)
    expect(entry.approvedBy).toBeUndefined()
    expect(entry.collabApproval).toEqual({ summaryId: expect.any(String), decisionId: expect.any(String) })
  }
  expect(mocks.verify).toHaveBeenCalledOnce()
  const updated = message({ ...testing, stageIndex: 3 }, 6, 'summary', '未确认新版')
  await expect(cloudDelivery({ ...updated, stageIndex: testing.stageIndex }, requirement, verify)).rejects.toThrow('审批')
  expect(mocks.verify).toHaveBeenCalledOnce()
})

it('按仓库调用绑定成员及其执行引擎，保留已确认的契约', async () => {
  const { coding, requirement } = setup(true)
  mocks.edit.mockResolvedValueOnce({ ...artifact, branch: target.branch, summary: '已修改',
    changes: [{ status: 'M', path: 'src/index.ts' }] })
  mocks.edit.mockResolvedValue({ ...artifact, artifact: '20261222-101011', branch: target.branch, summary: '已修改',
    changes: [{ status: 'M', path: 'src/index.ts' }] })
  await cloudDelivery(coding, requirement, request)
  const orders = mocks.edit.mock.calls.map(([order]) => order)
  expect(orders[0]).toMatchObject({ actorId: '2', provider: 'codex', projectId: 42 })
  expect(orders[1]).toMatchObject({ actorId: '5', provider: 'pi', model: 'pi-model', projectId: 43 })
  expect(JSON.parse(orders[1].context).collaboration.decisions.join()).toContain('page:number')
  expect(nodeInputs(coding, coding.stageIndex).find(input => input.id === 'contract')?.contract).toBe('page:number')
})

it('缺少指定审批、错误成员或旧版审批时拒绝执行', async () => {
  const { coding, requirement } = setup()
  for (const messages of [
    coding.messages.slice(0, -1),
    [...coding.messages.slice(0, -1), { ...coding.messages.at(-1)!, actorId: 1 }],
    [...coding.messages, { ...coding.messages.at(-2)!, id: crypto.randomUUID() }],
  ]) {
    await expect(cloudDelivery({ ...coding, messages }, requirement, request)).rejects.toThrow('审批')
  }
  expect(mocks.edit).not.toHaveBeenCalled()
})

it('测试指定审批人时，人工补证不能绕过节点审批', () => {
  const { testing, requirement } = setup()
  const stages = testing.stages.map(stage => stage.slot === 'tester' ? { ...stage, approverId: 8 } : stage)
  const s = blockVerification({ ...testing, stages }, requirement, new VerificationBlock('manual', '待补证'), 1)
  expect(() => verificationReply(s, requirement, 1, '补充凭证', 'manualEvidence')).toThrow('成员 #8')
  expect(verificationReply(s, requirement, 1, '', 'retry').stageIndex).toBe(testing.stageIndex)
})

it('冻结后风险变化只产生建议，不改写原编排', () => {
  const { coding, requirement } = setup()
  const original = structuredClone(coding.workflowSnapshot)
  expect(riskAdvice(coding, requirement)).toBeUndefined()
  expect(riskAdvice(coding, { ...requirement, scope: '退款与权限' })).toContain('资金相关')
  expect(coding.workflowSnapshot).toEqual(original)
})

it('批注修订保留原产物来源，已审批的旧版不能替代新版', () => {
  const { coding } = setup()
  const summary = coding.messages.find(m => m.type === 'summary')!
  summary.docId = 'plan1'
  const plan = { id: 'plan1', kind: 'plan' as const, actorId: 4, version: 1, title: '方案', summary: '', markdown: '旧版', createdAt: '' }
  const updated = message({ ...coding, docs: [plan, { ...plan, id: 'plan2', version: 2, markdown: '新版' }],
    comments: [{ docId: plan.id, actorId: 1, text: '修订', anchor: '1', createdAt: '' }] },
    2, 'summary', '已修订', { commentIndex: 0, docId: 'plan2' })
  expect(() => nodeInputs(updated, updated.stageIndex)).toThrow('重新审批')
  const revised = { ...updated, stages: updated.stages.map(stage => stage.id === 'plan' ? { ...stage, approverId: undefined } : stage) }
  expect(nodeInputs(revised, revised.stageIndex)[0]).toMatchObject({ document: '新版', documentId: 'plan2' })
})
