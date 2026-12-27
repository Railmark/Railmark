import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '@/lib/collab/runner'
import { codeModeEnabled, saveCodeMode } from '@/lib/collab/execution-settings'
import { nodeDefaults } from '@/lib/collab/node-settings'
import { nodeInputs } from '@/lib/collab/flow-inputs'
import { conclude } from '@/lib/collab/relay'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'

const { runAgent, scope, reports, riskAdvice } = vi.hoisted(() => ({
  runAgent: vi.fn(), scope: vi.fn(), reports: [] as string[], riskAdvice: vi.fn(),
}))
vi.mock('mygo-runtime', () => ({ Channel: class { close() {} } }))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: scope }))
vi.mock('@/lib/collab/plan', () => ({ runnerId: () => 'api:custom' }))
vi.mock('@/lib/cloud/local-git-bridge', () => ({ gitScope: () => '' }))
vi.mock('@/lib/cloud/workflow-auth', () => ({ syncCloudExecutionSession: vi.fn() }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { runAgent } }))
vi.mock('@/lib/collab/work-copy', () => ({
  deliveryEvidence: (_s: unknown, _r: unknown, _request: unknown, _signal: unknown, _copies: unknown, out: string[]) => {
    out.push(...reports)
    return reports.length ? ['独立验证'] : []
  },
}))
vi.mock('@/lib/collab/delivery-evidence', () => ({ riskAdvice }))

const bot: TeamActor = { id: 2, teamId: 1, displayName: '专家', kind: 'bot', enabled: true }
const req = {
  id: 1, title: '查订单', key: 'RM-1', projects: [], acceptance: '显示订单', versionId: 1, parentId: 0,
  category: '', direction: '', state: 'todo', priority: 'normal', assignee: '', labels: [], sortOrder: 0,
  squadId: 0, workflowId: 9, background: '', implementation: '', scope: '', sourceUrl: '', updatedAt: '', latestLog: '',
} satisfies Requirement
const reply = { codeMode: true, summary: '建议', unverifiedItems: [], evidence: [] }
const task = { id: 'T1', text: '查询|订单\n列表', tags: ['AC1'], dependsOn: [] }
const probe = { tag: 'AC1', scenario: '首屏', input: '订单', expected: '列表', actual: '未实测' }
let session: CollabSession
beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  })
  scope.mockReturnValue('one')
  runAgent.mockReset()
  riskAdvice.mockReset()
  reports.length = 0
  session = {
    id: 'room', name: '群', workflowId: 9, requirementId: 1, requirementKey: 'RM-1', stageIndex: 0,
    status: 'running', runId: 'round', updatedAt: '', revision: 1, messages: [], docs: [], comments: [], assets: [],
    workflowSnapshot: { version: 'a', name: '专家', skipped: [], skippedIds: [], cloud: false, targetDigest: '',
      risk: { level: 1, reasons: [], multi: false, policy: {} } },
    stages: [
      { id: 'start', title: '分析', slot: 'custom', actorId: 2, inputs: [], nodePolicy: nodeDefaults('custom') },
      { id: 'next', title: '评审', slot: 'custom', actorId: 3, inputs: ['start'], approverId: 1,
        nodePolicy: { ...nodeDefaults('custom'), review: true } },
    ],
  }
})
afterEach(() => vi.unstubAllGlobals())

const run = (data: unknown, revision = false, consult = false, wave = false) => {
  runAgent.mockResolvedValueOnce(JSON.stringify(data))
  return execute(session, req, bot, 'team', false, () => {}, new AbortController().signal, revision,
    consult ? { id: 'q', type: 'human', actorId: 1, text: '核对', createdAt: '' } : undefined,
    wave ? { lookup: false, limit: 2 } : undefined)
}

it('本机按团队和编排流隔离，关闭后保留原 JSON 指令与请求形状', async () => {
  expect(codeModeEnabled(9)).toBe(true)
  expect(saveCodeMode(9, false)).toBe(true)
  expect(codeModeEnabled(10)).toBe(true)
  await run({ summary: '旧版', unverifiedItems: ['边界'] })
  expect(runAgent.mock.calls[0][0]).not.toHaveProperty('codeMode')
  expect(runAgent.mock.calls[0][0].prompt).toContain('仅输出一个 JSON 对象')
  scope.mockReturnValue('two')
  expect(codeModeEnabled(9)).toBe(true)
  await run({ summary: '旧版兼容', unverifiedItems: [] })
  expect(runAgent.mock.calls[1][0]).toMatchObject({ codeMode: true })
})

it('旧 JSON 只消费当前节点允许的字段，未开提问仍拦截', async () => {
  const result = await run({ summary: '建议', unverifiedItems: [], passed: true, tasks: [task], probes: [probe],
    replacement: '替换', results: ['通过'], findings: [{ invalid: true }] })
  expect(result.passed).toBe(false)
  expect(result.codeRecords).toBeUndefined()
  expect(result.replacement).toBeUndefined()
  expect(result.results).toBeUndefined()
  await expect(run({ summary: '建议', unverifiedItems: [], question: '仅限允许提问' })).rejects.toThrow('未开启提问')
  session.workflowSnapshot = undefined
  session.stages[0] = { actorId: 2, slot: 'spec_reviewer', title: '评审' }
  await expect(run({ summary: '旧群', unverifiedItems: [], passed: true })).resolves.toMatchObject({ passed: true })
  expect(runAgent.mock.calls[2][0]).not.toHaveProperty('codeMode')
})

it('咨询仅答复，修订仅替换段落，并发保留只读限制', async () => {
  await expect(run({ ...reply, passed: true }, false, true)).rejects.toThrow('不允许')
  await expect(run(reply, false, true)).resolves.toEqual({ summary: '建议', unverifiedItems: [] })
  await expect(run({ ...reply, replacement: '新版' }, true)).resolves.toMatchObject({ replacement: '新版' })
  await expect(run({ ...reply, replacement: '新版', tasks: [task] }, true)).rejects.toThrow('不允许')
  session.stages[0].wave = 1
  await run(reply, false, false, true)
  expect(runAgent.mock.calls[4][0]).toMatchObject({ codeMode: true, readOnly: true, targets: [], copies: [] })
})

it('任务和场景进入下游，真实引用才能通过评审，人工审批仍需独立确认', async () => {
  session = conclude(session, req, await run({ ...reply, output: '待核对', tasks: [task], probes: [probe] }), 1)
  const input = nodeInputs(session, 1)[0]
  expect(input.output).toContain('查询&#124;订单<br>列表')
  expect(input.output).toContain('模型描述（仅供核对）')
  const citation = { inputId: input.messageId, quote: '待核对' }
  await expect(run({ ...reply, passed: true })).rejects.toThrow('逐份引用')
  await expect(run({ summary: '旧版', passed: true, unverifiedItems: [] })).resolves.toMatchObject({ passed: false })
  await expect(run({ ...reply, passed: true, citations: [{ ...citation, quote: '编造' }] })).rejects.toThrow('原文')
  const result = await run({ ...reply, passed: true, citations: [citation] })
  expect(result.unverifiedItems).toEqual([])
  expect(conclude(session, req, result, 1).gate).toMatchObject({ approval: true, ownerActorId: 1 })
})

it('风险变化和评审意见写入摘要与下游产物，沿用指定审批人', async () => {
  session = conclude(session, req, await run({ ...reply, output: '草案' }), 1)
  const input = nodeInputs(session, 1)[0]
  const citation = { inputId: input.messageId, quote: '草案' }
  riskAdvice.mockReturnValue('签署范围变化')
  const risk = await run({ ...reply, output: '存在风险', passed: true, citations: [citation] })
  expect(risk.passed).toBe(false)
  expect(risk.unverifiedItems).toContain('签署范围变化')
  const result = await run({ ...reply, output: '审查结果', findings: [{ ...citation, text: '待补充' }] })
  const next = conclude(session, req, result, 1)
  expect(next.gate).toMatchObject({ approval: true, ownerActorId: 1 })
  const summary = next.messages.find(m => m.type === 'summary' && m.stageIndex === 1)
  expect(summary?.text).toContain('待复核')
  expect(summary?.nodeOutput?.body).toContain('待复核')
  expect(summary?.nodeOutput?.body).toContain('待补充')
})

it('未知依赖、循环与旧验收版本均阻断，缺项仅标记待核对', async () => {
  await expect(run({ ...reply, tasks: [{ ...task, dependsOn: ['T0'] }] })).rejects.toThrow('未知依赖')
  await expect(run({ ...reply, tasks: [{ ...task, dependsOn: ['T1'] }] })).rejects.toThrow('循环')
  session.docs.push({ id: 'r', kind: 'requirement', version: 2, title: '', summary: '', markdown: '', acceptance: ['新版'],
    actorId: 1, createdAt: '' })
  await expect(run({ ...reply, tasks: [task] })).rejects.toThrow('当前版本')
  await expect(run({ ...reply, probes: [probe] })).rejects.toThrow('当前版本')
  await expect(run({ ...reply, tasks: [{ ...task, tags: ['AC1V2'] }] })).resolves.toMatchObject({ summary: '建议' })
})

it('实测依赖验证器标签，模型自报不能放行', async () => {
  session.stages[0].slot = 'tester'
  await expect(run({ ...reply, probes: [{ ...probe, actual: '通过' }] })).rejects.toThrow('实测证据')
  const result = await run({ ...reply, results: ['通过'], probes: [probe] })
  expect(result.results).toEqual(['未实测'])
  expect(conclude(session, req, result, 1).docs[0].markdown).toContain('| AC1 | 显示订单 | 未实测 |')
  reports.push('ok 1 - AC1 订单')
  const checked = await run({ ...reply, results: ['通过'], probes: [{ ...probe, actual: '显示列表' }] })
  expect(conclude(session, req, checked, 1).docs[0].markdown).toContain('通过 · AC1 订单')
})
