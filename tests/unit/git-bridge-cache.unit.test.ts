import { expect, it, vi } from 'vitest'
import { Desk } from '../../lib/mygo'
import { GitOps } from '../../lib/mygo-git'
import { useTeamStore } from '../../lib/cloud/team-store'
import { resolveCloudLocalBindings } from '../../lib/cloud/local-git-bridge'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

it('shares an inventory within scope and invalidates it when the team changes', async () => {
  const count = 500
  const projects = Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    canonicalRemote: 'https://git.example.org/Org/' + i,
  }))
  const entries = projects.map(({ id, canonicalRemote }) => ({
    directory: { id, projectId: id, path: '/checkouts/' + id, remote: canonicalRemote },
    projectName: String(id),
    identity: 'repo' + id,
    branch: 'main',
    issue: '',
  }))
  const init = useTeamStore.getState()
  const getItem = vi.fn((_key: string) => null)
  vi.stubGlobal('window', { localStorage: { getItem } })
  useTeamStore.setState({
    activeTeamId: 1,
    user: { id: 'qa', name: 'QA', email: '' },
    teams: [1, 2].map((id) => ({ id, name: 'T', role: 'owner', source: 'cloud', issuePrefix: 'RM' })),
  })
  const native = vi.spyOn(GitOps, 'localRepositories').mockResolvedValue(entries)
  vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  try {
    const value = await resolveCloudLocalBindings(1, projects)
    expect(value.get(500)?.match?.directory.id).toBe(500)
    expect(getItem.mock.calls.filter((call) => String(call[0]).endsWith('v1'))).toHaveLength(1)
    await resolveCloudLocalBindings(1, projects)
    expect(native).toHaveBeenCalledTimes(1)
    useTeamStore.setState({ activeTeamId: 2 })
    await resolveCloudLocalBindings(2, projects)
    expect(native).toHaveBeenCalledTimes(2)
  } finally {
    useTeamStore.setState(init)
    vi.unstubAllGlobals()
  }
})
