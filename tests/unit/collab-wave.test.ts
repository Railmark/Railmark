import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { drive } from '@/lib/collab/drive'
import { executionLimits, executionSettings, saveExecutionSettings } from '@/lib/collab/execution-settings'
import { confirmResume } from '@/lib/collab/resume'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import { memStorage } from './cloud-workflow-migration-fixtures'
import { reply } from '@/lib/collab/relay'
import { acceptanceTags } from '@/lib/collab/documents'
import type { TeamActor } from '@/lib/cloud/types'

const { actors, execute, abort, scope } = vi.hoisted(() => ({
  actors: [1, 2].map(id => ({ id, kind: 'bot', enabled: true, botEngine: 'custom' })),
  execute: vi.fn(), abort: vi.fn(), scope: vi.fn(),
}))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: () => ({ actors }) } }))
vi.mock('@/lib/cloud/scope', () => ({ generation: () => 1, scopeKey: scope }))
vi.mock('@/lib/collab/activity-sync', () => ({ updateEvents: vi.fn() }))
vi.mock('@/lib/collab/runner', () => ({ execute }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { agentControl: abort } }))
const req = { id: 1, projects: [] } as unknown as Requirement
const summary = { summary: '已核对', unverifiedItems: [] }
let session: CollabSession
let control: AbortController

beforeEach(() => {
  vi.stubGlobal('localStorage', memStorage())
  scope.mockReturnValue('team')
  execute.mockReset().mockResolvedValue(summary)
  abort.mockReset().mockResolvedValue(undefined)
  control = new AbortController()
  session = {
    id: 's', name: '并行', requirementId: 1, requirementKey: 'R-1', workflowId: 3, stageIndex: 0, status: 'running',
    workflowSnapshot: { version: 'v', name: '会审', skipped: [], skippedIds: [], cloud: false, targetDigest: '',
      risk: { level: 1, reasons: [], multi: false, policy: {} } },
    stages: actors.map(actor => ({ id: String(actor.id), title: '专家', actorId: actor.id, wave: 1, slot: 'sre', inputs: [] })),
    revision: 1, updatedAt: '', messages: [], docs: [], comments: [], assets: [],
  }
})
afterEach(() => vi.unstubAllGlobals())

const run = (me = 3) => drive(session, req, 'team', false, me, 1, control.signal, undefined,
  async state => { session = state; return state }, async () => control.signal.throwIfAborted())

it.each(['串行', '并发', '人工', '审批', '依赖', '新版本'])('退回左侧时按输入复用右侧 · %s', async mode => {
  const roster = actors as unknown as TeamActor[]
  roster.push({ id: 3, kind: 'human', enabled: true } as TeamActor)
  try {
    if (mode === '并发') saveExecutionSettings(3, { parallel: true })
    if (mode === '人工') session.stages[1].actorId = 3
    if (mode === '审批') session.stages[1].approverId = 3
    if (mode === '依赖') session.stages[1] = { ...session.stages[1], inputs: ['1'], wave: undefined }
    session.stages.push({ id: 'join', slot: 'custom', title: '汇合', actorId: 1, inputs: ['1', '2'], rejectTo: '1', approverId: 3 })
    const request = { ...req, revision: 1 }
    const driveFlow = () => drive(session, request, 'team', false, 3, 1, control.signal, undefined,
      async state => { session = JSON.parse(JSON.stringify(state)); return session }, async () => {})
    await driveFlow()
    if (session.stageIndex === 1) {
      session = reply(session, 3, '确认通过', 'accept', false, roster, request)
      await driveFlow()
    }
    expect(session.stageIndex).toBe(2)
    const original = session.messages.filter(m => m.stageIndex === 1)
    session = reply(session, 3, '请修改左侧', 'reject', false, roster, request)
    if (mode === '新版本') request.revision++
    execute.mockClear()
    await driveFlow()
    const repeated = mode === '依赖' || mode === '新版本'
    expect(execute.mock.calls.map(call => call[0].stageIndex)).toEqual(repeated ? [0, 1, 2] : [0, 2])
    expect(session.gate?.approval).toBe(true)
    if (!repeated) expect(session.messages.filter(m => m.stageIndex === 1)).toEqual(original)
  } finally {
    roster.pop()
  }
})

it('无主持时冻结验收依据，变化后重新确认，旧版 AC 证据失效', async () => {
  const roster = actors as unknown as TeamActor[]
  roster.push({ id: 3, kind: 'human', enabled: true } as TeamActor)
  try {
    const request = { ...req, acceptance: '原标准' }
    session.stages.unshift({ id: 'freeze', slot: 'freeze', actorId: 3, title: '确认', inputs: [] })
    session.stages.push({ id: 'review', slot: 'review', actorId: 3, title: '验收', inputs: ['1', '2'] })
    const driveFlow = () => drive(session, request, 'team', false, 3, 1, control.signal, undefined,
      async state => { session = state; return session }, async () => {})
    await driveFlow()
    session = reply(session, 3, '确认需求', 'accept', false, roster, request)
    await driveFlow()
    expect(session.gate?.kind).toBe('acceptance')
    request.acceptance = '新版标准'
    expect(() => reply(session, 3, '确认通过', 'accept', false, roster, request)).toThrow('重新澄清')
    session = reply(session, 3, '按新版重测', 'retest', false, roster, request)
    expect(session.stageIndex).toBe(0)
    await driveFlow()
    expect(acceptanceTags(session, request)).toEqual(['AC1V2'])
    session = reply(session, 3, '确认需求', 'accept', false, roster, request)
    await driveFlow()
    expect(session.gate?.kind).toBe('acceptance')
    expect(execute).toHaveBeenCalledTimes(4)
  } finally {
    roster.pop()
  }
})

it('默认关闭，流程独立设置和全局限制分别生效', () => {
  expect(executionSettings(3)).toEqual({ parallel: false, retry: false, limit: 2 })
  saveExecutionSettings(3, { parallel: true, retry: true })
  saveExecutionSettings(4, { limit: 1 })
  expect(executionSettings(3)).toEqual({ parallel: true, retry: true, limit: 1 })
  scope.mockReturnValue('other')
  expect(executionSettings(3)).toEqual({ parallel: false, retry: false, limit: 1 })
})

it('工作流上限继承本机，单独设置时取较小值，其他开关与团队独立保存', async () => {
  expect(executionLimits(3)).toEqual({ device: 2, flow: 'inherit' })
  saveExecutionSettings(3, { flowLimit: 1, parallel: true })
  saveExecutionSettings(3, { retry: true })
  expect(executionLimits(3)).toEqual({ device: 2, flow: 1 })
  expect(executionSettings(3)).toEqual({ parallel: true, retry: true, limit: 1 })
  expect(executionSettings(4).limit).toBe(2)
  await run()
  expect(execute.mock.calls.map(call => call[9])).toEqual([{ lookup: false, limit: 1 }, { lookup: false, limit: 1 }])
  saveExecutionSettings(4, { limit: 1 })
  saveExecutionSettings(3, { flowLimit: 2 })
  expect(executionSettings(3).limit).toBe(1)
  expect(executionLimits(3)).toEqual({ device: 1, flow: 2 })
  saveExecutionSettings(3, { flowLimit: 'inherit' })
  expect(executionLimits(3)).toEqual({ device: 1, flow: 'inherit' })
  saveExecutionSettings(3, { limit: 2, flowLimit: 1 })
  scope.mockReturnValue('other')
  expect(executionLimits(3)).toEqual({ device: 2, flow: 'inherit' })
})

it('保留旧配置，非法设置与损坏的流程存储不能放宽本机上限', () => {
  localStorage.setItem('railmark.collab.execution.["team",3]', '{"parallel":true,"retry":true}')
  expect(executionSettings(3)).toEqual({ parallel: true, retry: true, limit: 2 })
  expect(saveExecutionSettings(3, { flowLimit: 3 as 2 })).toBe(false)
  saveExecutionSettings(3, { limit: 1 })
  localStorage.setItem('railmark.collab.execution.["team",3]', 'broken')
  expect(executionSettings(3)).toEqual({ parallel: false, retry: false, limit: 1 })
})

it('只读分支恢复原轮次不提示重跑，配置失效时不发起新调用', async () => {
  saveExecutionSettings(3, { parallel: true })
  execute.mockRejectedValueOnce(Error('网络中断'))
  await expect(run()).rejects.toThrow('网络中断')
  session.status = 'running'
  session.messages.pop()
  const confirm = vi.fn(() => false)
  vi.stubGlobal('window', { confirm })
  const resume = confirmResume(session, req, actors as TeamActor[], 3)
  expect(resume?.lookupId).toBe(session.runId)
  expect(confirm).not.toHaveBeenCalled()
  session.stages[0].wave = undefined
  execute.mockClear()
  await expect(drive(session, req, 'team', false, 3, 1, control.signal, undefined,
    async state => state, async () => {}, resume?.lookupId)).rejects.toThrow('只读分支执行配置已变化')
  expect(execute).not.toHaveBeenCalled()
})

it('同时启动只读分支，按节点顺序提交，未完成的兄弟节点不进入上下文', async () => {
  saveExecutionSettings(3, { parallel: true })
  const ready = Promise.withResolvers<void>()
  execute.mockImplementationOnce(async () => { await ready.promise; return summary })
    .mockImplementationOnce(async () => { ready.resolve(); return summary })
  await run()
  expect(execute.mock.calls.map(call => call[9])).toEqual([{ lookup: false, limit: 2 }, { lookup: false, limit: 2 }])
  expect(session.messages.map(m => [m.actorId, m.type])).toEqual([[1, 'plan'], [1, 'summary'], [2, 'plan'], [2, 'summary']])
  expect(session.status).toBe('completed')
})

it('首个分支失败时保留第二个已返回结果，断线重连只查询旧轮次', async () => {
  saveExecutionSettings(3, { parallel: true, retry: true })
  execute.mockRejectedValueOnce(Error('网络中断'))
  await expect(run()).rejects.toThrow('网络中断')
  expect(session.status).toBe('failed')
  expect(execute).toHaveBeenCalledTimes(2)
  const second = execute.mock.calls[1][0].runId
  session.status = 'running'
  execute.mockRejectedValueOnce(Error('[READ_ONLY_MISSING]'))
  await expect(run()).rejects.toThrow('READ_ONLY_MISSING')
  expect(execute.mock.calls[2][9]).toMatchObject({ lookup: true })
  session.status = 'running'
  await run()
  expect(execute.mock.calls.at(-1)?.[0].runId).toBe(second)
  expect(execute.mock.calls.at(-1)?.[9]).toMatchObject({ lookup: true })
  expect(session.status).toBe('completed')
})

it('仅对启动前的容量不足重试一次，取消时取消两个请求', async () => {
  saveExecutionSettings(3, { parallel: true, retry: true })
  execute.mockRejectedValueOnce(Error('[READ_ONLY_BUSY]'))
  await run()
  expect(execute).toHaveBeenCalledTimes(3)
  session = { ...session, id: 's2', status: 'running', stageIndex: 0, messages: [] }
  execute.mockImplementation(async () => {
    await new Promise(resolve => control.signal.addEventListener('abort', resolve, { once: true }))
    control.signal.throwIfAborted()
  })
  const work = run()
  await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(5))
  control.abort()
  await expect(work).rejects.toThrow()
  expect(abort).toHaveBeenCalledTimes(2)
  expect(session.messages.some(m => m.type === 'summary')).toBe(false)
})

it.each(['审批', '提问', '仓库', '批次'])('%s场景回退串行', async kind => {
  saveExecutionSettings(3, { parallel: true })
  if (kind === '审批') session.stages[1].approverId = 3
  if (kind === '提问') session.stages[1].nodePolicy = { questions: true, review: false, outputName: '', requirements: '' }
  if (kind === '批次') localStorage.setItem('railmark.collab.batch.["team",3]', '1')
  if (kind === '仓库') {
    await drive(session, { ...req, projects: [{} as Requirement['projects'][number]] }, 'team', false, 3, 1,
      control.signal, undefined, async state => state, async () => {})
  } else await run()
  expect(execute.mock.calls.every(call => call[9] === undefined)).toBe(true)
})
