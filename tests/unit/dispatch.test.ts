import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dispatch } from '@/lib/dispatch'

const context = vi.hoisted(() => ({ epoch: 0, source: 'cloud', desktop: false, rpc: vi.fn() }))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => context.desktop }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc: context.rpc }) }))
vi.mock('@/lib/cloud/scope', () => ({
  generation: () => context.epoch,
  ensureCurrent: (previous: number) => { if (previous !== context.epoch) throw new Error('stale') },
}))
vi.mock('@/lib/cloud/team-store', () => ({
  useTeamStore: { getState: () => ({
    activeTeamId: 4, teams: [{ id: 4, source: context.source }], user: { id: 'viewer' },
  }) },
}))
vi.mock('@/lib/i18n', () => ({ t: (text: string) => text, displayError: (text: string) => text }))

describe('Bot 执行请求', () => {
  beforeEach(() => {
    context.desktop = false
    context.source = 'cloud'
    context.rpc.mockReset()
  })

  it('uses the authenticated team and forwards the reviewed policy, device and attempt', async () => {
    const input = {
      requirementId: 31, commentId: 'original', botId: 2, mode: 'personal' as const,
      version: 'approved', nodeId: 'selected', retryOf: 'failed',
    }
    context.rpc.mockResolvedValue({ data: { id: 'new', status: 'queued' } })
    for (const client of ['web', 'desktop']) {
      context.desktop = client === 'desktop'
      expect(await dispatch.ask(input)).toEqual({ id: 'new', status: 'queued' })
      expect(context.rpc).toHaveBeenLastCalledWith('dispatch', { t: 4, account: 'viewer', op: 'ask', p: { ...input, client } })
    }
  })

  it('does not query Supabase for local spaces or expose stale account data', async () => {
    context.source = 'local'
    await expect(dispatch.state()).rejects.toThrow('请重新选择团队')
    expect(context.rpc).not.toHaveBeenCalled()
    context.source = 'cloud'
    context.rpc.mockResolvedValue({ data: { jobs: [{}] } })
    const read = dispatch.state(31)
    context.epoch++
    await expect(read).rejects.toThrow('stale')
  })

  it('surfaces a refused change without retrying', async () => {
    context.rpc.mockResolvedValue({ error: { message: '仅管理员可调整授权或预算' } })
    await expect(dispatch.budget({ amount: 3, calls: 1, timezone: 'UTC', currency: 'CNY' })).rejects.toThrow('仅管理员')
    expect(context.rpc).toHaveBeenCalledTimes(1)
  })
})
