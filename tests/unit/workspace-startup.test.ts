import { afterEach, expect, it, vi } from 'vitest'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Workspace } from '@/lib/mygo'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

const empty: Workspace = {
  versions: [], requirements: [], projects: [], lastVersionId: 0, versionSortMode: 'custom', projectGrouping: false,
}
const reload = useWorkspace.getState().reload

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  useTeamStore.setState(useTeamStore.getInitialState())
  useWorkspace.setState(useWorkspace.getInitialState())
})

it('retains Backlog chosen during startup without carrying an issue across workspaces', () => {
  useWorkspace.getState().openVersion(0)
  useTeamStore.setState({ activeTeamId: 22, initialized: true })
  expect(useWorkspace.getState()).toMatchObject({ view: 'version', versionId: 0 })
  useWorkspace.setState({ data: empty, view: 'requirement', requirementId: 42 })
  useTeamStore.setState({ activeTeamId: 33 })
  expect(useWorkspace.getState()).toMatchObject({ view: 'dashboard', data: null, requirementId: 0 })
})

it('shares the first read while keeping active refreshes independent', async () => {
  const load = vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockResolvedValue(empty)
  await Promise.all([reload(), reload()])
  expect(load).toHaveBeenCalledTimes(1)
  await Promise.all([reload(), reload()])
  expect(load).toHaveBeenCalledTimes(3)
})

it('releases the startup queue for retry and ignores a late result from the same team', async () => {
  vi.useFakeTimers()
  const slow = Promise.withResolvers<Workspace>()
  const load = vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockReturnValueOnce(slow.promise).mockResolvedValueOnce(empty)
  const opening = expect(reload()).rejects.toThrow(/超时|too long/)
  await vi.advanceTimersByTimeAsync(15_000)
  await opening
  expect(load.mock.calls[0][0]?.aborted).toBe(true)
  expect(useWorkspace.getState().error).toMatch(/超时|too long/)
  await reload()
  slow.resolve({ ...empty, lastVersionId: 31 })
  await vi.advanceTimersByTimeAsync(1)
  expect(useWorkspace.getState()).toMatchObject({ data: empty, error: '', versionId: 0 })
  expect(vi.getTimerCount()).toBe(0)
})
