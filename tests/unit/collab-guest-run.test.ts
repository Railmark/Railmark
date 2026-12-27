import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { claimConsult, type ConsultItem } from '@/lib/collab/guest-consult'
import { GuestNotStarted, runGuest } from '@/lib/collab/guest-run'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamActor } from '@/lib/cloud/types'
import { saveCodeMode } from '@/lib/collab/execution-settings'

const { runAgent, finishAgentTurn, agentControl, env, ledger } = vi.hoisted(() => ({
  runAgent: vi.fn(), finishAgentTurn: vi.fn(), agentControl: vi.fn(),
  env: { cloud: false, providers: vi.fn(), state: vi.fn(), status: vi.fn() },
  ledger: { acquire: vi.fn(), confirmExecution: vi.fn(), renew: vi.fn(), release: vi.fn() },
}))
vi.mock('mygo-runtime', () => ({ Channel: class { close() {} } }))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1, ensureCurrent: () => {} }))
vi.mock('@/lib/dispatch', () => ({ dispatch: { state: env.state } }))
vi.mock('@/lib/consult/device', () => ({ nodeScope: (mode: string) => ({ mode, gitScope: 'git', teamId: 1 }) }))
vi.mock('@/lib/mygo-consult', () => ({ consultNode: env.status }))
vi.mock('@/lib/cloud/local-git-bridge', () => ({ gitScope: () => 'git' }))
vi.mock('@/lib/cloud/workflow-auth', () => ({ syncCloudExecutionSession: vi.fn() }))
vi.mock('@/lib/collab/store', () => ({
  context: () => ({ ledger, session, member: { id: 1 } }),
  useCollab: { getState: () => ({ busy: [], conflicts: [], offline: false }) },
}))
vi.mock('@/lib/collab/plan', () => ({
  currentMember: () => ({ team: { id: 1, spaceKey: 'local' }, cloud: env.cloud }),
  runnerId: () => 'api:custom',
}))
vi.mock('@/lib/bot-assist-client', () => ({ detectBotRunnersClient: env.providers }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { runAgent, finishAgentTurn, agentControl } }))
const bot: TeamActor = { id: 4, teamId: 1, kind: 'bot', botEngine: 'custom', displayName: '专家', enabled: true }
const session: CollabSession = {
  id: 'room', name: '群', workflowId: 9, requirementId: 1, requirementKey: 'RM-1',
  status: 'blocked', stageIndex: 0, stages: [{ title: '评审', slot: 'review', actorId: 1 }],
  docs: [], messages: [], comments: [], assets: [], revision: 1, updatedAt: '',
}
const item: ConsultItem = { id: 'ask', actorId: bot.id, name: bot.displayName, guest: true, question: '核对边界', state: 'queued' }
beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  })
  runAgent.mockReset()
  finishAgentTurn.mockReset()
  env.cloud = false
  env.providers.mockResolvedValue({ runtime: 'desktop', directProviders: [{ id: 'custom', configured: true, protocol: 'openai' }] })
  env.state.mockResolvedValue({
    policies: [{ botId: 4, mode: 'team', nodeId: 'assigned', model: 'model', version: '1', engine: 'custom' }],
    nodes: [{ id: 'assigned', kind: 'computer', mode: 'team', mine: true, online: true, protocol: 1, engines: ['custom'] }],
  })
  env.status.mockResolvedValue({ nodeId: 'assigned', engines: ['custom'] })
  ledger.acquire.mockResolvedValue('lease')
  ledger.confirmExecution.mockResolvedValue(undefined)
  ledger.release.mockResolvedValue(undefined)
  ledger.renew.mockResolvedValue(undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('首次领取调用只读模型，断线恢复仅查同一轮次缓存', async () => {
  runAgent.mockRejectedValueOnce(Error('连接中断')).mockResolvedValueOnce('{"summary":"待核对","unverifiedItems":["边界"]}')
  const first = claimConsult('queue', item, false, true)
  await expect(runGuest(session, bot, first.rows[0], first.lookupOnly)).rejects.toThrow('连接中断')
  const recovery = claimConsult('queue', first.rows[0], false)
  await expect(runGuest(session, bot, recovery.rows[0], recovery.lookupOnly)).resolves.toBe('待核对\n边界')
  expect(runAgent.mock.calls[0][0]).toMatchObject({
    readOnly: true, lookupOnly: false, copies: [], targets: [], engine: 'api:custom', localLimit: 1, runId: 'ask',
  })
  expect(runAgent.mock.calls[1][0]).toEqual({ ...runAgent.mock.calls[0][0], lookupOnly: true })
  expect(session.messages).toEqual([])
})

it('仅未调用模型的首次预检失败可以手动重新发送，结果不明与查询失败不能视作未发送', async () => {
  env.providers.mockRejectedValueOnce(Error('未配置服务'))
  await expect(runGuest(session, bot, item, false)).rejects.toBeInstanceOf(GuestNotStarted)
  expect(runAgent).not.toHaveBeenCalled()
  const unknown = Error('连接中断')
  runAgent.mockRejectedValueOnce(unknown)
  await expect(runGuest(session, bot, item, false)).rejects.toBe(unknown)
  await expect(runGuest(session, { ...bot, enabled: false }, item, true)).rejects.not.toBeInstanceOf(GuestNotStarted)
  expect(runAgent).toHaveBeenCalledTimes(1)
})

it('异常回答结束原轮次，不自动重发', async () => {
  runAgent.mockResolvedValueOnce('invalid')
  await expect(runGuest(session, bot, item, false)).rejects.toThrow()
  expect(finishAgentTurn).toHaveBeenCalledWith('local', 'room', 'ask', 'run.failed', '临时咨询结果格式无效')
  expect(runAgent).toHaveBeenCalledTimes(1)
})

it('临时咨询仅允许答复，跟随编排流开关', async () => {
  runAgent.mockResolvedValueOnce('{"codeMode":true,"summary":"待核对","unverifiedItems":[],"passed":true}')
  await expect(runGuest(session, bot, item, false)).rejects.toThrow('仅允许 reply')
  expect(runAgent.mock.calls[0][0]).toMatchObject({ codeMode: true, readOnly: true, targets: [] })
  saveCodeMode(session.workflowId, false)
  runAgent.mockResolvedValueOnce('{"summary":"待核对","unverifiedItems":["边界"]}')
  await expect(runGuest(session, bot, item, false)).resolves.toBe('待核对\n边界')
  expect(runAgent.mock.calls[1][0]).not.toHaveProperty('codeMode')
})

it('关闭临时咨询的群拒绝直接发送和恢复队列', async () => {
  const closed: CollabSession = {
    ...session, workflowSnapshot: {
      allowGuestBots: false, version: 'a', name: '关闭临时咨询', skipped: [], skippedIds: [], cloud: false,
      targetDigest: '', risk: { level: 1, reasons: [], multi: false, policy: { workflow: 'light', experts: [], parallel: false } },
    },
  }
  await expect(runGuest(closed, bot, item, false)).rejects.toThrow('当前临时 Bot 不可用')
  await expect(runGuest(closed, bot, item, true)).rejects.toThrow('当前临时 Bot 不可用')
  expect(runAgent).not.toHaveBeenCalled()
})

it('已入群的临时 Bot 使用本机团队授权，持有租约执行只读调用', async () => {
  env.cloud = true
  runAgent.mockResolvedValueOnce('{"summary":"完成","unverifiedItems":[]}')
  await expect(runGuest(session, bot, { ...item, invited: true }, false)).resolves.toBe('完成')
  expect(env.providers).not.toHaveBeenCalled()
  expect(env.status).toHaveBeenCalledWith({ mode: 'team', gitScope: 'git', teamId: 1 }, 'status')
  expect(ledger.confirmExecution).toHaveBeenCalledWith(session, 'lease')
  expect(ledger.confirmExecution).toHaveBeenCalledBefore(runAgent)
  expect(runAgent).toHaveBeenCalledBefore(ledger.release)
  expect(ledger.release).toHaveBeenCalledWith(session.id, 'lease')
  expect(runAgent.mock.calls[0][0]).toMatchObject({
    mode: 'cloud', gitScope: 'git', cloudTeamId: 1, requirementId: 1, sessionId: 'room', readOnly: true, lookupOnly: false,
  })
})

it('显式授权的新咨询须已入群并确认执行租约，拒绝时不改用个人额度', async () => {
  env.cloud = true
  await expect(runGuest(session, bot, item, false)).rejects.toThrow('请先邀请')
  expect(ledger.acquire).not.toHaveBeenCalled()
  ledger.confirmExecution.mockRejectedValueOnce(Error('租约失效'))
  await expect(runGuest(session, bot, { ...item, invited: true }, false)).rejects.toThrow('租约失效')
  expect(ledger.release).toHaveBeenCalledWith(session.id, 'lease')
  expect(runAgent).not.toHaveBeenCalled()
  expect(env.providers).not.toHaveBeenCalled()
})

it('临时 Bot 恢复只读缓存不取租约、不检查新密钥、不重发', async () => {
  env.cloud = true
  runAgent.mockResolvedValueOnce('{"summary":"已缓存","unverifiedItems":[]}')
  await expect(runGuest(session, bot, item, true)).resolves.toBe('已缓存')
  expect(env.state).not.toHaveBeenCalled()
  expect(env.providers).not.toHaveBeenCalled()
  expect(ledger.acquire).not.toHaveBeenCalled()
  expect(runAgent.mock.calls[0][0]).toMatchObject({ lookupOnly: true, readOnly: true })
})

it('旧云端会话的临时 Bot 仍检查个人服务与 OpenAI 协议', async () => {
  env.cloud = true
  env.state.mockResolvedValueOnce({ policies: [] })
  env.providers.mockResolvedValueOnce({ runtime: 'desktop', directProviders: [{ id: 'custom', configured: true, protocol: 'other' }] })
  await expect(runGuest(session, bot, item, false)).rejects.toThrow('兼容 OpenAI')
  expect(ledger.acquire).not.toHaveBeenCalled()
  expect(runAgent).not.toHaveBeenCalled()
})

it('临时 Bot 失去租约后中止当前分支并释放租约，不重复调用', async () => {
  vi.useFakeTimers()
  env.cloud = true
  const started = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<string>()
  runAgent.mockImplementationOnce(() => { started.resolve(); return reply.promise })
  agentControl.mockImplementationOnce(async () => { reply.reject(Error('已中止')) })
  ledger.renew.mockRejectedValueOnce(Error('租约已被接管'))
  const result = expect(runGuest(session, bot, { ...item, invited: true }, false)).rejects.toThrow('租约已被接管')
  await started.promise
  await vi.advanceTimersByTimeAsync(30000)
  await result
  expect(agentControl).toHaveBeenCalledWith('team', session.id, item.id, 'abort', '')
  expect(ledger.release).toHaveBeenCalledWith(session.id, 'lease')
  expect(runAgent).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})
