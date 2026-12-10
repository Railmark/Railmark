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
