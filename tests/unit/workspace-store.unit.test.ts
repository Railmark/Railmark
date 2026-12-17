import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspace } from '../../lib/workspace-store'

describe('useWorkspace team sub-view navigation', () => {
  beforeEach(() => {
    useWorkspace.setState({
      data: null,
      error: '',
      versionId: 0,
      requirementId: 0,
      projectId: 0,
      newRequirementId: 0,
      view: 'dashboard',
      lastTeamView: 'team-squads',
      git: undefined,
    })
  })

  it('tracks lastTeamView, restores it when section is omitted, and clears git', () => {
    expect(useWorkspace.getState().lastTeamView).toBe('team-squads')
    useWorkspace.getState().setGit({ directoryId: 1, name: 'Railmark', path: '/tmp/railmark' })
    useWorkspace.getState().openTeam('team-bots')

    let state = useWorkspace.getState()
    expect(state.view).toBe('team-bots')
    expect(state.lastTeamView).toBe('team-bots')
    expect(state.git).toBeUndefined()

    state.openDashboard()
    expect(useWorkspace.getState().view).toBe('dashboard')

    useWorkspace.getState().openTeam()
    expect(useWorkspace.getState().view).toBe('team-bots')

    useWorkspace.getState().openTeam('team-workflow')
    state = useWorkspace.getState()
    expect(state.view).toBe('team-workflow')
    expect(state.lastTeamView).toBe('team-workflow')
  })
})

import { vi } from 'vitest'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useTeamStore } from '../../lib/cloud/team-store'

it('late reads and queued writes from A never replace the error in B', async () => {
  const a = Promise.withResolvers<Awaited<ReturnType<typeof WorkspaceAdapter.loadWorkspace>>>()
  const read = vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockReturnValueOnce(a.promise).mockRejectedValueOnce(new Error('B 请求失败'))
  const write = vi.spyOn(WorkspaceAdapter, 'setProjectGrouping')
  const loading = useWorkspace.getState().reload().catch(() => {})
  await Promise.resolve()
  const queued = useWorkspace.getState().setProjectGrouping(true).catch(() => {})
  useTeamStore.setState({ activeTeamId: 22 })
  const next = useWorkspace.getState().reload().catch(() => {})
  a.resolve({ versions: [], requirements: [], projects: [], lastVersionId: 42, versionSortMode: '', projectGrouping: false })
  await Promise.all([loading, queued, next])
  expect(read).toHaveBeenCalledTimes(2)
  expect(write).not.toHaveBeenCalled()
  expect(useWorkspace.getState()).toMatchObject({ data: null, error: 'B 请求失败', versionId: 0 })
})
