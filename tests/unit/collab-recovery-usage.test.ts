import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { aggregateUsage, usageEntries, usageRange } from '@/lib/collab/usage'
import { loadUsage } from '@/lib/collab/usage-sync'
import { recover, retryLookup, UncertainReply } from '@/lib/collab/agent-recovery'
import { retrySettings, saveExecutionSettings } from '@/lib/collab/execution-settings'
import type { AgentRequest } from '@/lib/mygo-automation'

const { recoverAgent, runAgent, agentEvents } = vi.hoisted(() => ({ recoverAgent: vi.fn(), runAgent: vi.fn(), agentEvents: vi.fn() }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { recoverAgent, runAgent, agentEvents } }))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1 }))
vi.mock('@/lib/collab/plan', () => ({ currentMember: () => ({}) }))
beforeEach(() => {
  const map = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (id: string) => map.get(id), setItem: (id: string, value: string) => map.set(id, value) })
  vi.resetAllMocks()
  vi.useFakeTimers()
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('断线只查询原轮次，超出重试次数仍保留计划，不重复调用模型', async () => {
  const req = { runId: 'r', sessionId: 's' } as AgentRequest
  recoverAgent.mockResolvedValue({ reply: '' })
  const result = retryLookup(req, 'key', 2, new AbortController().signal).catch(e => e)
  await vi.runAllTimersAsync()
  expect(await result).toBeInstanceOf(UncertainReply)
  expect(recoverAgent).toHaveBeenCalledTimes(2)
  expect(runAgent).not.toHaveBeenCalled()
  recoverAgent.mockResolvedValue({ key: 'key', reply: 'done', data: '{"evidence":[],"reports":[],"record":{"checks":[]}}' })
  expect((await recover(req, 'key')).reply).toBe('done')
  await expect(recover(req, 'other')).rejects.toThrow()
})

it('分别保存两类重试策略，兼容旧布尔开关，拒绝越界', () => {
  expect(retrySettings(3)).toEqual({ busyRetries: 0, replayRetries: 0 })
  saveExecutionSettings(3, { retry: true })
  saveExecutionSettings(3, { replayRetries: 2 })
  expect(retrySettings(3)).toEqual({ busyRetries: 1, replayRetries: 2 })
  expect(saveExecutionSettings(3, { busyRetries: 4 })).toBe(false)
  expect(retrySettings(4)).toEqual({ busyRetries: 0, replayRetries: 0 })
})

it('按轮次、成员、节点、模型和会话汇总实际计数，区分未报告与零值', () => {
  const event = { runId: 'r', timestamp: '', actorId: '3' }
  const usage = { ...event, seq: 2, type: 'model.usage', payload: { usage: { model: 'm', input: 4, output: 0 } } }
  const entries = usageEntries({ s: [
    { ...event, seq: 1, type: 'run.started', payload: { stage: '研发' } },
    usage, usage, { ...usage, seq: 3 },
    { ...event, seq: 4, runId: 'r2', type: 'run.started', payload: { stage: '测试' } },
  ] })
  expect(aggregateUsage(entries, 'model')[0].sums).toEqual({ input: 8, output: 0 })
  expect(aggregateUsage(entries, 'stage').map(row => row.key)).toEqual(['研发', '测试'])
  expect(aggregateUsage(entries, 'session')[0].incomplete.has('input')).toBe(true)
  expect(aggregateUsage(entries, 'actor')[0].sums.total).toBeUndefined()
})

it('按节点 ID 区分同名节点，保留活动缓冲区中已丢失开始事件的用量', () => {
  const timestamp = '2026-12-27T01:00:00Z'
  const start = { type: 'run.started', seq: 1, runId: 'r1', timestamp, payload: { stage: '复核', stageId: 'left' } }
  const usage = { type: 'model.usage', seq: 2, runId: 'r1', timestamp, payload: { usage: { total: 8 } } }
  const history = { one: [start, usage, { ...usage, seq: 3, runId: 'r2', payload: { stageId: 'right', usage: { total: 2 } } }] }
  expect(aggregateUsage(usageEntries(history), 'stage').map(row => [row.key, row.sums.total])).toEqual([['left', 8], ['right', 2]])
  expect(usageRange(history)).toEqual({ from: Date.parse(timestamp), to: Date.parse(timestamp) })
})

it('从本机读取未打开的会话，隔离单个读取失败及工作区切换', async () => {
  const step = { type: 'model.usage', seq: 2, runId: 'r', timestamp: '', payload: { usage: { total: 5 } } }
  agentEvents.mockResolvedValueOnce([step, { type: 'thinking.delta' }]).mockRejectedValueOnce(Error('missing'))
  expect(await loadUsage('team', ['unopened', 'other'], 1)).toEqual({ records: { unopened: [step] }, failed: 1 })
  expect(agentEvents).toHaveBeenCalledWith('team', 'unopened', 0)
  expect(await loadUsage('team', ['unopened'], 2)).toEqual({ records: {}, failed: 0 })
  expect(agentEvents).toHaveBeenCalledTimes(2)
})

it('同一轮多个仓库分别记账，无用量的子任务不因其他仓库已上报而消失', () => {
  const base = { runId: 'id', timestamp: '', payload: { stageId: 'coder' } }
  const timeline = [
    { ...base, type: 'run.started', seq: 1, actorId: '1' },
    { ...base, type: 'model.invoked', seq: 2, actorId: '1' },
    { ...base, type: 'model.invoked', seq: 3, actorId: '2' },
    { ...base, type: 'model.usage', seq: 4, actorId: '2', payload: { usage: { total: 20 } } },
  ]
  const entries = usageEntries({ room: timeline })
  expect(aggregateUsage(entries, 'actor').map(row => [row.key, row.sums.total])).toEqual([['1', undefined], ['2', 20]])
  expect(aggregateUsage(entries, 'stage')[0].incomplete.has('total')).toBe(true)
})
