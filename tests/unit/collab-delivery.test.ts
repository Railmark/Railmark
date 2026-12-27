import { actors, artifact, journal, mocks, req, request, session, target, workflow } from './collab-delivery-fixture'
import { expect, it } from 'vitest'
import { blockVerification, verificationReply } from '@/lib/collab/verification-gate'
import { VerificationBlock } from '@/lib/collab/verification-block'
import { publish } from '@/lib/collab/documents'
import { pause, reply } from '@/lib/collab/relay'
import { sanitizeCloudVerificationReport } from '@/lib/cloud/workflow-record-sanitize'
import { cloudDelivery } from '@/lib/collab/cloud-delivery'
import { contractTemplate, deliveryContracts, sharedContract } from '@/lib/collab/contracts'
import { deserializeCloudWorkflowRecord } from '@/lib/cloud/workflow-record-repository'
import type { CollabSession } from '@/lib/collab/types'
import { coderA, makeDelivery, snapshot, tester } from './cloud-workflow-migration-fixtures'
import { compileFlow } from '@/lib/collab/flow-plan'

it('新会话使用发起时的实际节点，不随画布变更，且需求确认人与签署人一致', async () => {
  const compiled = compileFlow({ teamId: 10, cloud: true, actors, workflows: [workflow], squads: [], requirement: req },
    workflow, 1, {}, { approvals: { 'node-planner': 1 } })
  const state: CollabSession = { ...session, ...compiled, stageIndex: 2, messages: [
    message(0, 1, '确认需求', { type: 'human' }),
    message(1, 4, '确认结构'),
    message(1, 1, '确认通过', { type: 'human', approvedNodeId: 'node-planner' }),
  ] }
  mocks.team.mockReturnValue({ ...mocks.team(), workflows: [] })
  await expect(cloudDelivery({ ...state, messages: state.messages.slice(0, 2) }, req, request)).rejects.toThrow('审批人')
  await expect(cloudDelivery({ ...state, stages: state.stages.map(s => s.slot === 'freeze' ? { ...s, actorId: 4 } : s) },
    req, request)).rejects.toThrow('失效')
  await cloudDelivery(state, req, request)
  const run = deserializeCloudWorkflowRecord(journal, false).run!
  expect(run.plan.steps.map(s => s.id)).toEqual(state.stages.map(s => s.id))
  expect(run.log[0]).toMatchObject({ kind: 'freeze', operatorId: 1 })
  expect(run.log[1]).toMatchObject({ kind: 'pass', approvedBy: 1 })
  expect(run.runId).toBe(state.id)
})

it('沿用签署快照与工作流租约，写入 freeze、交付和独立测试回执', async () => {
  await cloudDelivery(session, req, request)
  expect(mocks.edit.mock.calls[0][0]).toMatchObject({
    leaseToken: 'private-token', leaseId: 'private-id', runId: session.id, revision: 1, snapshot,
    eventRunId: request.runId, eventSpaceKey: request.spaceKey, spaceKey: '', projectId: 42,
  })
  expect(journal).not.toMatch(/private-token|Users/)
  expect(deserializeCloudWorkflowRecord(journal, false).run?.log.at(-1)?.collabInputHash).toMatch(/^[0-9a-f]{64}$/)
  const ready = { ...session, stageIndex: 4, messages: [...session.messages,
    { id: '2', actorId: 2, stageIndex: 3, type: 'summary' as const, text: '实施完成', createdAt: '' }] }
  const report = '隔离 go test -count=1\n包 1 · GO_TEST_PASSED · 隔离行为测试通过 · AC1,AC2'
  const reports: string[] = []
  mocks.verify.mockResolvedValueOnce({ ...artifact, base: artifact.baseCommit, status: 'passed', report, diff: '' })
  await cloudDelivery(ready, req, { ...request, actorId: '3', stage: 'tester' }, undefined, reports)
  expect(reports).toEqual([report])
  expect(publish(ready, req, 3, 'report', { summary: '已测', unverifiedItems: [], reports, results: ['通过'] }).markdown)
    .toContain('| AC1 | AC1 兼容通过 | 通过 · AC1 |')
  expect(mocks.verify.mock.calls[0][0]).toMatchObject({ leaseToken: 'private-token', artifact: artifact.artifact })
  expect(JSON.parse(journal).run.log.map((v: { kind: string }) => v.kind)).toEqual(['freeze', 'pass', 'edit', 'pass', 'verify'])
  expect(mocks.lease).toHaveBeenCalledTimes(6)
})

it('云端验证分类只允许通过的 AC 编号，不上传用例名称、路径或日志', () => {
  const node = '隔离 node --test\nNODE_TEST_PASSED · Node 行为测试通过 · AC1'
  expect(sanitizeCloudVerificationReport(node, 'passed').report).toBe(node)
  for (const suffix of [' 支付', ',AC0', ' /Users/test', ',AC1'.repeat(32), '\nraw output']) {
    expect(sanitizeCloudVerificationReport(node + suffix, 'passed').report).not.toContain('AC1')
  }
  expect(sanitizeCloudVerificationReport(node, 'failed').report).not.toContain('AC1')
})

it('缺少产品签署时禁止执行', async () => {
  mocks.env.mockReturnValueOnce({ ...mocks.env(), history: [] })
  await expect(cloudDelivery(session, req, request)).rejects.toThrow('产品确认')
  expect(mocks.edit).not.toHaveBeenCalled()
})

function message(stageIndex: number, actorId: number, text: string, details: Partial<CollabSession['messages'][number]> = {}) {
  return { id: crypto.randomUUID(), type: 'summary' as const, createdAt: '', stageIndex, actorId, text, ...details }
}

const verifyRequest = { ...request, actorId: '3', stage: 'tester' }
const ready = { ...session, stageIndex: 4, messages: [...session.messages, message(3, 2, '实施完成')] }

it('人工验收退回研发时按编排退回并使用最新需求、实施方案和反馈，重试沿用当前轮副本', async () => {
  await cloudDelivery(session, req, request)
  await cloudDelivery(ready, req, verifyRequest)
  const correction = message(5, 1, '@CoderA 限制分页大小', { type: 'human', returnTo: 3 })
  const revised: CollabSession = {
    ...session, messages: [...ready.messages, correction],
    docs: [
      { id: 'req2', kind: 'requirement', actorId: 4, version: 2, title: '需求页', summary: '', markdown: 'AC2 每页最多 15 条', createdAt: '' },
      { id: 'plan2', kind: 'plan', actorId: 4, version: 2, title: '实施方案', summary: '', markdown: '服务端校验', createdAt: '' },
    ],
  }
  const next = { ...artifact, artifact: '20261226-123456', digest: 'c'.repeat(64), branch: target.branch,
    summary: '已修改', changes: [{ status: 'M', path: 'src/index.ts' }] }
  mocks.edit.mockResolvedValue(next)
  await cloudDelivery(revised, req, request)
  const order = mocks.edit.mock.calls[1][0]
  expect(order).toMatchObject({ epoch: 2, artifact: '' })
  expect(JSON.parse(order.context).collaboration).toEqual({
    requirements: 'AC2 每页最多 15 条', plan: '服务端校验', decisions: [correction.text],
  })
  await cloudDelivery(revised, req, { ...request, runId: crypto.randomUUID() })
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  expect(JSON.parse(journal).run.log.map((e: { kind: string }) => e.kind))
    .toEqual(['freeze', 'pass', 'edit', 'pass', 'verify', 'reject', 'edit'])
  await expect(cloudDelivery(ready, req, verifyRequest)).rejects.toThrow('协作内容不一致')
  expect(mocks.verify).toHaveBeenCalledTimes(1)
})

it('单纯退回测试节点复验，不重复改码', async () => {
  await cloudDelivery(session, req, request)
  await cloudDelivery(ready, req, verifyRequest)
  const feedback = message(5, 1, '补充测试证据', { type: 'human', returnTo: 4 })
  await cloudDelivery({ ...ready, messages: [...ready.messages, feedback] }, req, verifyRequest)
  expect(mocks.edit).toHaveBeenCalledTimes(1)
  expect(mocks.verify).toHaveBeenCalledTimes(2)
})

it.each(['重测', '@测试 重新测试', '按最新版本重新测试'])('方案升版后按新依据复验同摘要副本 %s', async text => {
  await cloudDelivery(session, req, request)
  await cloudDelivery(ready, req, verifyRequest)
  const report = publish(ready, req, 3, 'report', { summary: '已测', unverifiedItems: [] })
  const plan = publish(ready, req, 4, 'plan', { summary: '补充方案', unverifiedItems: [] })
  const review = pause({ ...ready, docs: [report, plan], stageIndex: 5 }, 1, 1, 'acceptance', '验收')
  const returned = reply(review, 1, text, text.startsWith('按') ? 'retest' : undefined, false,
    [{ ...tester, displayName: '测试' }], req, true)
  expect(returned.stageIndex).toBe(3)
  expect(returned.messages.at(-1)?.retestBasis).toBe(report.id)
  await cloudDelivery(returned, req, request)
  const testing = { ...returned, stageIndex: 4, messages: [...returned.messages, message(3, 2, '复验')] }
  const defect = { ...testing, messages: testing.messages.map(m => ({ ...m, retestBasis: undefined })) }
  await expect(cloudDelivery(defect, req, verifyRequest)).rejects.toThrow('修复后')
  await cloudDelivery(testing, req, verifyRequest)
  expect(mocks.verify).toHaveBeenCalledTimes(2)
})

it('退回需求主持后再次进入研发时，即使已存在副本也按新验收标准改码', async () => {
  await cloudDelivery(session, req, request)
  await cloudDelivery(ready, req, verifyRequest)
  const feedback = message(5, 1, '回到需求主持确认范围', { type: 'human', returnTo: 0 })
  const rerun = { ...session, messages: [...ready.messages, feedback, message(0, 4, '验收范围已调整'),
    message(2, 4, '方案已更新')] }
  await cloudDelivery(rerun, req, request)
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  expect(JSON.parse(mocks.edit.mock.calls[1][0].context).collaboration.decisions).toEqual([feedback.text])
  expect(JSON.parse(journal).run.log.filter((entry: { kind: string }) => entry.kind === 'reject')).toHaveLength(1)
})

it('缺少编排退回路径时阻断改码', async () => {
  const noReturn = { ...workflow, edges: workflow.edges.filter(edge => edge.id !== 'e-v-c') }
  mocks.team.mockReturnValue({ ...mocks.team(), workflows: [noReturn] })
  await cloudDelivery(session, req, request)
  await cloudDelivery(ready, req, verifyRequest)
  const feedback = message(5, 1, '请修复', { type: 'human', returnTo: 3 })
  await expect(cloudDelivery({ ...session, messages: [...ready.messages, feedback] }, req, request)).rejects.toThrow('退回路径')
  expect(mocks.edit).toHaveBeenCalledTimes(1)
})

function multiRepo() {
  const projects = [target, makeDelivery(43, 8, 'orders-web', 'frontend', 'manual')]
  const roster = [...actors, { ...coderA, id: 5, botRole: 'custom' as const, botConfig: { slotKey: 'contract' as const } }]
  mocks.team.mockReturnValue({ ...mocks.team(), actors: roster })
  mocks.env.mockReturnValue({ ...mocks.env(), actors: roster, projects })
  const stages = [...session.stages]
  stages.splice(3, 0, { title: '接口契约检查', actorId: 5, slot: 'contract' })
  const shared = message(3, 1, 'page:number', { type: 'human', contractApproval: 'shared' })
  const coding = { ...session, stageIndex: 4, stages, messages: [...session.messages, message(3, 5, '共享字段'), shared] }
  const actual = message(4, 1, '[1]\npage:number\n[2]\npage:number\nname:string', { type: 'human', contractApproval: 'delivery' })
  const testing = { ...coding, stageIndex: 5, messages: [...coding.messages, message(4, 2, '双仓交付'), actual] }
  const second = { ...artifact, artifact: '20261226-123456', digest: 'c'.repeat(64) }
  const changed = { ...second, branch: target.branch, summary: '已修改', changes: [{ status: 'M', path: 'src/index.ts' }] }
  mocks.edit.mockResolvedValueOnce({ ...changed, ...artifact }).mockResolvedValue(changed)
  mocks.verify.mockResolvedValueOnce({ ...artifact, base: artifact.baseCommit, status: 'passed', report: '通过', diff: '' })
    .mockResolvedValue({ ...second, base: second.baseCommit, status: 'passed', report: '通过', diff: '' })
  return { requirement: { ...req, projects }, coding, testing, shared, actual }
}

it('多仓必须由产品确认人明确确认共享契约及各仓库实际字段，保存后方可测试', async () => {
  const { requirement, coding, testing, shared, actual } = multiRepo()
  const ordinary = { ...shared, contractApproval: undefined }
  await expect(cloudDelivery({ ...coding, messages: [...coding.messages.slice(0, -1), ordinary] }, requirement, request))
    .rejects.toThrow('确认跨仓共享契约')
  await expect(cloudDelivery({ ...coding, messages: [...coding.messages.slice(0, -1), { ...shared, actorId: 8 }] }, requirement, request))
    .rejects.toThrow('确认跨仓共享契约')
  expect(mocks.edit).not.toHaveBeenCalled()
  const annotation = message(3, 5, '局部修订', { commentIndex: 0 })
  await cloudDelivery({ ...coding, messages: [...coding.messages, annotation] }, requirement, request)
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  expect(JSON.parse(mocks.edit.mock.calls[0][0].context).inputs).toContainEqual(expect.objectContaining({
    kind: 'contract', items: [{ id: 'contract', text: 'page:number' }],
  }))
  const incomplete = { ...testing, messages: testing.messages.slice(0, -1) }
  await expect(cloudDelivery(incomplete, requirement, verifyRequest)).rejects.toThrow('逐仓核对')
  const mismatch = { ...actual, text: '[1]\npage:number\n[2]\npage:string' }
  await expect(cloudDelivery({ ...incomplete, messages: [...incomplete.messages, mismatch] }, requirement, verifyRequest))
    .rejects.toThrow('类型不一致')
  expect(mocks.verify).not.toHaveBeenCalled()
  const revised = message(4, 2, '局部修订', { commentIndex: 1 })
  await cloudDelivery({ ...testing, messages: [...testing.messages, revised] }, requirement, verifyRequest)
  expect(mocks.verify).toHaveBeenCalledTimes(2)
  const pass = JSON.parse(journal).run.log.find((e: { step: { slot: string }, kind: string }) => e.step.slot === 'coder' && e.kind === 'pass')
  expect(pass.contracts).toEqual({
    '["project",42,"backend"]': 'page:number', '["project",43,"frontend"]': 'page:number\nname:string',
  })
})

it('共享字段及逐仓输入格式与界面模板一致，拒绝重复字段、缺仓和错序', () => {
  const { requirement } = multiRepo()
  const shared = sharedContract('page: number\r\nname: string')
  const template = contractTemplate(requirement, shared)
  expect(template).toBe('[1]\npage:number\nname:string\n[2]\npage:number\nname:string')
  expect(Object.values(deliveryContracts(requirement, shared, template.replaceAll('\n', '\r\n')))).toEqual([shared, shared])
  expect(() => sharedContract('page: number\npage: string')).toThrow('不允许重名')
  expect(() => deliveryContracts(requirement, shared, '[1]\npage:number')).toThrow('逐一填写')
  expect(() => deliveryContracts(requirement, shared, template.replace('[2]', '[1]'))).toThrow('重复')
})

it('多仓中断后重试仅补齐缺失仓库，新增反馈则重新生成全部副本', async () => {
  const { requirement, coding } = multiRepo()
  mocks.edit.mockReset().mockResolvedValueOnce({ ...artifact, branch: target.branch, summary: '已修改',
    changes: [{ status: 'M', path: 'src/index.ts' }] }).mockRejectedValueOnce(Error('连接中断'))
  await expect(cloudDelivery(coding, requirement, request)).rejects.toThrow('连接中断')
  mocks.edit.mockResolvedValue({ ...artifact, artifact: '20261226-123456', branch: target.branch, summary: '已修改',
    changes: [{ status: 'M', path: 'src/index.ts' }] })
  await cloudDelivery(coding, requirement, request)
  expect(mocks.edit.mock.calls.map(([order]) => order.projectId)).toEqual([42, 43, 43])
  const feedback = message(4, 1, '修改校验逻辑', { type: 'human', returnTo: 4 })
  await cloudDelivery({ ...coding, messages: [...coding.messages, feedback] }, requirement, request)
  expect(mocks.edit.mock.calls.map(([order]) => order.projectId)).toEqual([42, 43, 43, 42, 43])
})

it('双仓从验收退回契约后，重新确认共享字段并保留原记录、重做两个副本', async () => {
  const { requirement, coding, testing } = multiRepo()
  await cloudDelivery(coding, requirement, request)
  await cloudDelivery(testing, requirement, verifyRequest)
  const old = JSON.parse(journal).run.log
  const feedback = message(6, 1, '退回共享契约增加字段', { type: 'human', returnTo: 3 })
  const summary = message(3, 5, '增加字段')
  const approval = message(3, 1, 'page:number\nname:string', { type: 'human', contractApproval: 'shared' })
  const revised = { ...coding, messages: [...testing.messages, feedback, summary, approval] }
  await expect(cloudDelivery({ ...revised, messages: [...testing.messages, summary, approval] }, requirement, request))
    .rejects.toThrow('退回')
  await expect(cloudDelivery({ ...revised, messages: [...testing.messages, feedback, summary] }, requirement, request))
    .rejects.toThrow('确认跨仓共享契约')
  mocks.env.mockReturnValueOnce({ ...mocks.env(), history: [] })
  await expect(cloudDelivery(revised, requirement, request)).rejects.toThrow('产品确认')
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  for (const i of [1, 2]) {
    mocks.edit.mockResolvedValueOnce({ ...artifact, artifact: '20261226-23456' + i, digest: String(i).repeat(64),
      branch: target.branch, summary: '已修改', changes: [{ status: 'M', path: 'src/index.ts' }] })
  }
  await cloudDelivery(revised, requirement, request)
  expect(mocks.edit.mock.calls.map(([order]) => order.projectId)).toEqual([42, 43, 42, 43])
  expect(mocks.edit.mock.calls[2][0]).toMatchObject({ epoch: 2, artifact: '' })
  expect(JSON.parse(mocks.edit.mock.calls[2][0].context).inputs).toContainEqual(expect.objectContaining({
    kind: 'contract', items: [{ id: 'contract', text: approval.text }],
  }))
  const log = JSON.parse(journal).run.log
  expect(log.slice(0, old.length)).toEqual(old)
  expect(log.slice(old.length).map((entry: { kind: string }) => entry.kind)).toEqual(['reject', 'pass', 'edit', 'edit'])
  const retest = { ...revised, stageIndex: 5, messages: [...revised.messages, message(4, 2, '新交付')] }
  await expect(cloudDelivery(retest, requirement, verifyRequest)).rejects.toThrow('逐仓核对')
  expect(mocks.verify).toHaveBeenCalledTimes(2)
})

it.each(['manual', 'failed'] as const)('核验门 %s 修改方案后重新交付，只有待人工核验允许相同摘要复测', async status => {
  await cloudDelivery(session, req, request)
  mocks.verify.mockResolvedValueOnce({ ...artifact, base: artifact.baseCommit, status, report: '待核验', diff: '' })
  await expect(cloudDelivery(ready, req, verifyRequest)).rejects.toBeInstanceOf(VerificationBlock)
  const blocked = blockVerification(ready, req, new VerificationBlock(status, '待核验'), 1)
  const plan = publish(blocked, req, 4, 'plan', { summary: '修订方案', unverifiedItems: [] })
  const returned = verificationReply({ ...blocked, docs: [...blocked.docs, plan] }, req, 1, '重新运行验证', 'retry')
  expect(returned.stageIndex).toBe(3)
  await cloudDelivery(returned, req, request)
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  const testing = { ...returned, stageIndex: 4, messages: [...returned.messages, message(3, 2, '重新交付')] }
  if (status === 'manual') {
    await cloudDelivery(testing, req, verifyRequest)
    expect(mocks.verify).toHaveBeenCalledTimes(2)
  } else {
    await expect(cloudDelivery(testing, req, verifyRequest)).rejects.toThrow('修复后')
    expect(mocks.verify).toHaveBeenCalledTimes(1)
  }
})
