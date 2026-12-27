import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createCollabLedger } from '@/lib/collab/ledger'
import { launch, send, useCollab } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'

const { actors, rpc, execute, agentControl, finishAgentTurn } = vi.hoisted(() => ({
  actors: [
    { id: 1, kind: 'human', displayName: '产品', enabled: true },
    { id: 2, kind: 'bot', displayName: '研发', enabled: true },
  ],
  rpc: vi.fn(), execute: vi.fn(), agentControl: vi.fn(), finishAgentTurn: vi.fn(),
}))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1, ensureCurrent: () => {} }))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => false }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc }) }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: () => ({ actors }) } }))
vi.mock('@/lib/workspace-store', () => ({
  useWorkspace: { getState: () => ({ data: { requirements: [{ id: 1, title: '退款', acceptance: '', projects: [] }], versions: [] } }) },
}))
vi.mock('@/lib/collab/plan', () => ({
  currentMember: () => ({ team: { id: 1 }, member: actors[0], cloud: true }),
}))
vi.mock('@/lib/collab/runner', () => ({ execute }))
vi.mock('@/lib/collab/milestones', () => ({ mirrorMilestones: async () => {} }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { agentControl, finishAgentTurn } }))

const session: CollabSession = {
  id: 's', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, revision: 1, updatedAt: '',
  status: 'running', stageIndex: 0, stages: [{ actorId: 2, slot: 'coder', title: '研发' }],
  messages: [], comments: [], assets: [], docs: [],
}
const scope = { teamId: 1, actorId: 1, spaceKey: 'team', cloud: true }
const current = () => useCollab.getState().sessions[0]
const success = { data: [], error: null }

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  const cache = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => cache.get(k), setItem: (k: string, v: string) => cache.set(k, v) })
  vi.stubGlobal('BroadcastChannel', undefined)
  rpc.mockResolvedValue(success)
  agentControl.mockResolvedValue(undefined)
  finishAgentTurn.mockResolvedValue(undefined)
  useCollab.setState({ key: 'team', sessions: [session], ledger: createCollabLedger(scope) })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function startRun() {
  let start!: (signal: AbortSignal) => void
  let finish!: () => void
  const started = new Promise<AbortSignal>(resolve => { start = resolve })
  execute.mockImplementationOnce((...args: unknown[]) => new Promise((resolve, reject) => {
    const signal = args[6] as AbortSignal
    signal.addEventListener('abort', () => reject(Error('执行已中止')))
    finish = () => resolve({ summary: '完成', unverifiedItems: [] })
    start(signal)
  }))
  const run = send('', 'retry')
  const signal = await started
  return { run, signal, finish }
}

it('已有活跃会话只打开，不重新领取租约或调用模型', async () => {
  rpc.mockResolvedValueOnce({ data: [{ ...session, status: 'failed' }], error: null })
  const enter = vi.fn()
  await launch({ id: 1 } as Parameters<typeof launch>[0], { id: 1 } as Parameters<typeof launch>[1], '流程', enter)
  expect(enter).toHaveBeenCalledWith('s')
  expect(current().status).toBe('failed')
  expect(rpc.mock.calls.map(([, args]) => args.p_action)).toEqual(['list'])
  expect(execute).not.toHaveBeenCalled()
})

it('上次仅留计划，取消确认时不发请求也不更改会话', async () => {
  const interrupted: CollabSession = { ...session, runId: 'prior', messages: [
    { id: 'plan', actorId: 2, type: 'plan', stageIndex: 0, text: '执行中', createdAt: '' },
  ] }
  useCollab.setState({ sessions: [interrupted] })
  const confirm = vi.fn(() => false)
  vi.stubGlobal('window', { confirm })
  await send('', 'retry')
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('结果未知'))
  expect(current()).toBe(interrupted)
  expect(rpc).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
  expect(useCollab.getState().busy).toEqual([])
})

it('普通消息不能掩盖上一轮未提交的模型结果', async () => {
  const interrupted: CollabSession = { ...session, runId: 'prior', workflowSnapshot: {} as CollabSession['workflowSnapshot'],
    messages: [{ id: 'p', actorId: 2, type: 'plan', stageIndex: 0, text: '执行中', createdAt: '' },
      { id: 'm', actorId: 1, type: 'human', stageIndex: 0, text: '补充', createdAt: '' }] }
  useCollab.setState({ sessions: [interrupted] })
  const confirm = vi.fn(() => false)
  vi.stubGlobal('window', { confirm })
  await send('', 'retry')
  expect(confirm).toHaveBeenCalledOnce()
  expect(execute).not.toHaveBeenCalled()
  expect(rpc).not.toHaveBeenCalled()
})

it('续租短时断网只标记待确认，当前阶段仍可完成并在原修订号上恢复', async () => {
  const { run, signal, finish } = await startRun()
  rpc.mockResolvedValueOnce({ error: { message: 'Failed to fetch', code: '' } })
  await vi.advanceTimersByTimeAsync(30000)
  expect(signal.aborted).toBe(false)
  expect(useCollab.getState().offline).toBe(true)
  expect(agentControl).not.toHaveBeenCalled()
  finish()
  await run
  expect(current().status).toBe('completed')
  expect(current().messages.at(-1)?.type).toBe('summary')
  expect(rpc.mock.calls.at(-3)?.[1]).toMatchObject({ p_action: 'renew', p_expected: 3 })
})

it.each(['[LEASE_HELD] 其他成员正在执行', '[CAS_CONFLICT] 协作版本冲突'])('续租失效 %s 中止轮次并保留冲突，重开也不重放', async message => {
  const { run, signal } = await startRun()
  const runId = current().runId
  const remote = { ...current(), name: '新持有者', revision: 4 }
  rpc.mockClear().mockResolvedValueOnce({ error: { message } }).mockResolvedValueOnce({ error: { message } })
  await vi.advanceTimersByTimeAsync(30000)
  await run
  expect(signal.aborted).toBe(true)
  expect(agentControl).toHaveBeenCalledWith('team', 's', runId, 'abort', '')
  expect(finishAgentTurn).toHaveBeenCalledWith('team', 's', runId, 'run.canceled', expect.stringContaining(message))
  expect(current().status).toBe('failed')
  expect(current().messages.at(-1)).toMatchObject({ type: 'failed', canceled: true, text: expect.stringContaining(message) })
  expect(useCollab.getState().conflicts).toMatchObject([{ local: current(), canMerge: false }])
  expect(useCollab.getState().busy).toEqual([])
  rpc.mockResolvedValue({ data: [remote], error: null })
  const reopened = createCollabLedger(scope)
  expect(await reopened.list()).toEqual([current()])
  expect(reopened.conflicts()).toMatchObject([{ local: current(), remote, canMerge: false }])
  expect(rpc.mock.calls.map(([, args]) => args.p_action)).toEqual(['renew', 'release', 'list', 'list'])
})

it('离线计划重放时确认失租，原执行仍能在本机落下终止记录', async () => {
  const ledger = useCollab.getState().ledger!
  const expired = { error: { message: '[LEASE_HELD] 其他成员正在执行' } }
  rpc.mockImplementation(async (_, p) => {
    if (p.p_action === 'save' && p.p_snapshot.messages.at(-1)?.type === 'plan')
      return { error: { message: 'Failed to fetch', code: '' } }
    if (p.p_action === 'list') return { data: [remote], error: null }
    if (p.p_action === 'renew' && remote) return expired
    return success
  })
  let remote: CollabSession | undefined
  finishAgentTurn.mockImplementationOnce(async () => {
    remote = { ...current(), revision: current().revision - 1, messages: [] }
    await ledger.list()
  })
  await send('', 'retry')
  expect(execute).not.toHaveBeenCalled()
  expect(current().status).toBe('failed')
  expect(current().messages.at(-1)).toMatchObject({ type: 'failed' })
  expect(ledger.conflicts()).toMatchObject([{ local: current(), canMerge: false }])
  rpc.mockReset().mockResolvedValue({ data: [remote], error: null })
  await createCollabLedger(scope).list()
  expect(rpc.mock.calls.every(([, p]) => p.p_action === 'list')).toBe(true)
})
