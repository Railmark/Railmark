import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyPending, type Checkpoint } from '@/lib/orchestration/checkpoint'
import { openJournal } from '@/lib/orchestration/journal'
import { enqueue, type JobControl } from '@/lib/orchestration/queue'

const configureGitMock = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})
const configureCloudSessionMock = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})
const selectSpaceMock = vi.fn(async () => {})

vi.mock('@/lib/mygo-git', () => ({
  GitOps: {
    configureGit: (...args: unknown[]) => configureGitMock(...args),
    localRepositories: async () => [],
  },
}))
vi.mock('@/lib/mygo-automation', () => ({
  Automation: {
    configureCloudSession: (...args: unknown[]) => configureCloudSessionMock(...args),
  },
}))
vi.mock('@/lib/cloud/desktop-profile', () => ({
  desktopProfile: () => ({ profile: 'prof-1', teams: [{ id: 1, spaceKey: 'sk-1' }] }),
  onProfileChange: () => () => {},
  openDesktopSpace: async (_id: number, check: () => void) => {
    check()
    await selectSpaceMock()
    return 'sk-1'
  },
}))
vi.mock('@/lib/cloud/runtime', () => ({
  isDesktopRuntime: () => true,
  useIsDesktopRuntime: () => true,
}))

const memStorage = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}

describe('Phase 1-B-F3 取消信号、心跳非重入与零项目监听', () => {
  afterEach(() => {
    vi.useRealTimers()
    configureGitMock.mockClear()
    configureCloudSessionMock.mockClear()
  })

  it('单次瞬时失败恢复，连续两次失败触发 AbortSignal 与 onCancel 且阻止心跳重入与晚到成功覆盖', async () => {
    vi.useFakeTimers()
    let rev = 0
    let body = JSON.stringify({ policy: {} } satisfies Checkpoint)
    let renewCalls = 0
    let releaseFirstRenew: (() => void) | undefined
    const outcomes: Array<'slow' | 'fail' | 'ok'> = ['slow', 'fail', 'fail']

    const journal = await openJournal(memStorage(), 'f3:req:1', {
      key: 'req:1',
      command: async (_expected, nextBody, owner) => {
        if (!nextBody && owner) {
          renewCalls++
          const mode = outcomes.shift() ?? 'ok'
          if (mode === 'slow') {
            await new Promise<void>(resolve => { releaseFirstRenew = resolve })
            return { locked: true, revision: 0, body: '' }
          }
          if (mode === 'fail') throw Error('network glitch')
          return { locked: true, revision: 0, body: '' }
        }
        if (!nextBody) return { locked: false, revision: rev, body }
        rev++
        body = nextBody
        return { locked: Boolean(owner), revision: rev, body: '' }
      },
    })

    const onCancel = vi.fn()
    const published: Checkpoint[] = []
    const started = Promise.withResolvers<JobControl>()
    const blocked = Promise.withResolvers<void>()
    const jobPromise = enqueue('f3:req:1', journal, '改码', next => published.push(next), async (_commit, control) => {
      started.resolve(control)
      await blocked.promise
    }, { onCancel })
    const stopped = expect(jobPromise).rejects.toThrow('network glitch')
    const control = await started.promise
    // Slow first renew, then a skipped overlapping tick.
    await vi.advanceTimersByTimeAsync(20_000)
    expect(renewCalls).toBe(1)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(renewCalls).toBe(1)
    releaseFirstRenew?.()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(renewCalls).toBe(2)
    expect(control.signal.aborted).toBe(false)
    expect(onCancel).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(renewCalls).toBe(3)
    expect(control.signal.aborted).toBe(true)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onCancel).toHaveBeenCalledWith(expect.any(Error), control.jobId)
    await stopped
    blocked.resolve()
    await Promise.resolve()
    // Late success MUST NOT clear job status via publish({ job: undefined }).
    expect(published.some(r => r.job === undefined)).toBe(false)
  })

  it('零项目云团队首次进入即安装切换取消监听，切团队与登出均调用 ConfigureGit 清空与会话清理', async () => {
    const { useTeamStore } = await import('@/lib/cloud/team-store')
    const { resolveCloudLocalBindings } = await import('@/lib/cloud/local-git-bridge')

    useTeamStore.setState({
      user: { id: 'u1', email: 'u1@example.com', name: 'U1' },
      activeTeamId: 10,
      teams: [
        { id: 10, name: 'Team 10', source: 'cloud', role: 'owner', issuePrefix: 'T1' },
        { id: 20, name: 'Team 20', source: 'cloud', role: 'owner', issuePrefix: 'T2' },
      ],
    })

    // Zero projects!
    const map = await resolveCloudLocalBindings(10, [])
    expect(map.size).toBe(0)
    expect(configureGitMock).toHaveBeenCalledWith(expect.any(String), 1, true, [])
    configureGitMock.mockClear()
    configureCloudSessionMock.mockClear()

    // Switch team -> must cancel scope & clear cloud session!
    useTeamStore.setState({ activeTeamId: 20 })
    await vi.waitFor(() => {
      expect(configureGitMock).toHaveBeenCalledWith('', 0, false, [])
      expect(configureCloudSessionMock).toHaveBeenCalledWith({
        gitScope: '', cloudTeamId: 0, endpoint: '', publishableKey: '', accessToken: '',
      })
    })

    configureGitMock.mockClear()
    configureCloudSessionMock.mockClear()

    // Sign out -> must also cancel scope & clear cloud session!
    useTeamStore.setState({ user: null })
    await vi.waitFor(() => {
      expect(configureGitMock).toHaveBeenCalledWith('', 0, false, [])
      expect(configureCloudSessionMock).toHaveBeenCalledWith({
        gitScope: '', cloudTeamId: 0, endpoint: '', publishableKey: '', accessToken: '',
      })
    })

    // Keep unused import type clear.
    expect(emptyPending.text).toBe('')
  })
})
