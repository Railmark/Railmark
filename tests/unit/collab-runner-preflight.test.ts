import { beforeEach, expect, it, vi } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import { checkRunners } from '@/lib/collab/plan'

const env = vi.hoisted(() => ({
  desktop: true, cloud: true, epoch: 1, state: vi.fn(), local: vi.fn(), personal: vi.fn(),
}))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => env.desktop }))
vi.mock('@/lib/cloud/scope', () => ({
  generation: () => env.epoch,
  ensureCurrent: (epoch: number) => { if (epoch !== env.epoch) throw Error('工作区已切换') },
}))
vi.mock('@/lib/cloud/team-store', () => ({
  useTeamStore: { getState: () => ({
    teams: [{ id: 1, source: env.cloud ? 'cloud' : 'local' }], activeTeamId: 1, actors: [],
  }) },
}))
vi.mock('@/lib/dispatch', () => ({ dispatch: { state: env.state } }))
vi.mock('@/lib/mygo-consult', () => ({ consultNode: env.local }))
vi.mock('@/lib/consult/device', () => ({ nodeScope: (mode: string) => ({ mode, teamId: 1, gitScope: 'git' }) }))
vi.mock('@/lib/bot-assist-client', () => ({ detectBotRunnersClient: env.personal }))
vi.mock('@/components/workspace/requirement/use-workflow-record', () => ({ workflowStorageKeys: vi.fn() }))

const bot: TeamActor = { id: 4, teamId: 1, enabled: true, kind: 'bot', botEngine: 'custom', displayName: '评审' }
const node = { id: 'bound', mode: 'team', mine: true, online: true, kind: 'computer', protocol: 1, engines: ['custom', 'grok', 'pi', 'pi:openai'] }
const policy = { botId: bot.id, mode: 'team', nodeId: 'bound', engine: 'custom', model: 'pinned', version: 'v1' }
const check = (...actors: TeamActor[]) => checkRunners(actors.map(a => ({
  actorId: a.id, title: a.displayName, slot: 'review',
})), actors)

beforeEach(() => {
  vi.resetAllMocks()
  env.desktop = true
  env.cloud = true
  env.state.mockResolvedValue({ nodes: [node], policies: [policy] })
  env.local.mockResolvedValue({ nodeId: 'bound', engines: node.engines })
  env.personal.mockResolvedValue({ runtime: 'desktop', runners: [], directProviders: [{ id: 'custom', configured: true }] })
})

it('团队直连和 CLI 只认当前电脑的团队能力，多节点共用本次预检结果', async () => {
  const bots: TeamActor[] = [bot, { ...bot, id: 5, botEngine: 'grok' }, { ...bot, id: 6, botEngine: 'pi' }]
  env.state.mockResolvedValueOnce({ nodes: [node], policies: bots.map(b => ({
    ...policy, botId: b.id, engine: b.botEngine, model: b.botEngine === 'pi' ? 'openai/gpt-5' : 'pinned',
  })) })
  await check(...bots)
  expect(env.state).toHaveBeenCalledTimes(1)
  expect(env.local).toHaveBeenCalledExactlyOnceWith({ mode: 'team', teamId: 1, gitScope: 'git' }, 'status')
  expect(env.personal).not.toHaveBeenCalled()
})

it.each([
  ['anthropic/claude', ['pi', 'pi:anthropic']],
  ['openai/gpt-5', ['pi', 'pi:xai']],
  ['gpt-5', node.engines],
])('团队 Pi 模型 %s 必须同时匹配本机和云端已授权的提供商', async (model, engines) => {
  env.local.mockResolvedValueOnce({ nodeId: node.id, engines })
  env.state.mockResolvedValueOnce({ nodes: [node], policies: [{ ...policy, engine: 'pi', model }] })
  await expect(check({ ...bot, botEngine: 'pi' })).rejects.toThrow('请为 Pi 选择团队电脑已授权的模型提供商')
  expect(env.personal).not.toHaveBeenCalled()
})

it.each([
  ['已撤销', [], 'bound', ['custom']],
  ['其他成员', [{ ...node, mine: false }], 'bound', ['custom']],
  ['首选个人设备', [{ ...node, mode: 'personal', preferred: true }], 'bound', ['custom']],
  ['非指定电脑', [node], 'other', ['custom']],
  ['未配对', [node], '', ['custom']],
  ['本机缺引擎', [node], 'bound', ['grok']],
  ['云端缺引擎', [{ ...node, engines: [] }], 'bound', ['custom']],
  ['离线', [{ ...node, online: false }], 'bound', ['custom']],
] as const)('团队设备%s时不降级为已配置的个人引擎', async (_, nodes, nodeId, engines) => {
  env.state.mockResolvedValueOnce({ nodes, policies: [policy] })
  env.local.mockResolvedValueOnce({ nodeId, engines })
  await expect(check(bot)).rejects.toThrow(/电脑|引擎/)
  expect(env.personal).not.toHaveBeenCalled()
})

it('授权查询失败、数据缺失或引擎已变化时不尝试个人配置', async () => {
  env.state.mockRejectedValueOnce(Error('网络异常')).mockResolvedValueOnce({})
  await expect(check(bot)).rejects.toThrow('网络异常')
  await expect(check(bot)).rejects.toThrow('授权或设备已变化')
  await expect(check({ ...bot, botEngine: 'grok' })).rejects.toThrow('授权或设备已变化')
  expect(env.personal).not.toHaveBeenCalled()
})

it('个人策略、无策略和本地空间仍要求个人引擎可用', async () => {
  env.state.mockResolvedValueOnce({ policies: [{ ...policy, mode: 'personal' }] }).mockResolvedValueOnce({ policies: [] })
  env.personal.mockResolvedValue({ runtime: 'desktop', runners: [], directProviders: [] })
  await expect(check(bot)).rejects.toThrow('未检测到')
  await expect(check(bot)).rejects.toThrow('未检测到')
  env.cloud = false
  await expect(check(bot)).rejects.toThrow('未检测到')
  expect(env.personal).toHaveBeenCalledTimes(3)
  expect(env.state).toHaveBeenCalledTimes(2)
  expect(env.local).not.toHaveBeenCalled()
})

it('混合编排按 Bot 分开核对团队授权和个人引擎', async () => {
  const personal: TeamActor = { ...bot, id: 7, botEngine: 'codex' }
  env.personal.mockResolvedValueOnce({ runtime: 'desktop', runners: [{ id: 'codex', available: true }] })
  await check(bot, personal)
  expect(env.personal).toHaveBeenCalledTimes(1)
  expect(env.local).toHaveBeenCalledTimes(1)
})

it('网页和其他团队不能预检，读取本机状态期间切换工作区会中止', async () => {
  env.desktop = false
  await expect(check(bot)).rejects.toThrow('桌面端')
  env.desktop = true
  await expect(check({ ...bot, teamId: 2 })).rejects.toThrow('已停用')
  expect(env.state).not.toHaveBeenCalled()
  env.local.mockImplementationOnce(async () => { env.epoch++; return { nodeId: 'bound', engines: node.engines } })
  await expect(check(bot)).rejects.toThrow('工作区已切换')
})
