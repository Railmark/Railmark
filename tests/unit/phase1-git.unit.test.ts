import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { matchLocalDirectory, normalizeGitRemote, resolveCloudLocalBindings } from '../../lib/cloud/local-git-bridge'
import { useTeamStore } from '../../lib/cloud/team-store'
import { buildCloudWorkspace, mapCloudProject, mapCloudVersion } from '../../lib/cloud/workspace-mapper'
import { Desk, type Workspace } from '../../lib/mygo'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useWorkspace } from '../../lib/workspace-store'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const teamState = useTeamStore.getState()
const workspaceState = useWorkspace.getState()
const remote = 'https://git.example.org/team/web'
const dir = { id: 11, projectId: 7, remote, path: '/tmp/checkout-a' }

beforeEach(() => {
  useTeamStore.setState({
    initialized: true, cloudConfigured: true, activeTeamId: 1,
    user: { id: 'tester', name: 'Tester', email: 'tester@example.org' },
    teams: [1, 2].map(id => ({ id, name: 'Team' + id, role: 'member', source: 'cloud', issuePrefix: 'T' })),
  })
  useWorkspace.setState({ data: null, error: '' })
})

afterEach(() => {
  useTeamStore.setState(teamState)
  useWorkspace.setState(workspaceState)
  vi.restoreAllMocks()
})

test('non-default ports on a self-hosted git server stay distinct', () => {
  expect(normalizeGitRemote('https://git.example.org:8443/team/web')).not.toEqual(normalizeGitRemote(remote))
})

test('ambiguous remote requires explicit choice instead of first match', () => {
  expect(matchLocalDirectory(remote, [dir, { ...dir, id: 22, path: '/tmp/checkout-b' }])).toBeNull()
})

test('an explicit binding wins when several checkouts share the same remote', () => {
  const other = { ...dir, id: 22, path: '/tmp/checkout-b' }
  expect(matchLocalDirectory(remote, [dir, other], 22)?.directory.id).toBe(22)
})

test('do not silently retarget a stale manual binding', () => {
  expect(matchLocalDirectory(remote, [dir], 99)).toBeNull()
})


test('preserves enterprise path case and treats only default ports as implicit', () => {
  const key = normalizeGitRemote
  expect(key('https://git.example.org:443/team/web.git/')).toEqual(key(remote))
  expect(key('http://git.example.org:80/team/web')).toEqual(key('http://git.example.org/team/web'))
  expect(key('ssh://git@git.example.org:22/team/web')).toEqual(key('git@git.example.org:team/web'))
  expect(key('ssh://git@git.example.org:2222/team/web')).not.toEqual(key(remote))
  expect(key('https://git.example.org/Team/Web')).not.toEqual(key(remote))
  expect(key('https://u:secret@git.example.org/team/web?token=secret#fragment')).toEqual(key(remote))
  expect(key('git@github.com:Team/Web.git')).toEqual(key('https://github.com/team/web'))
  expect(key('https://git.example.org/a/../team/web')).toBe('')
  expect(key('/private/team/web')).toBe('')
  expect(key('user:secret@git.example.org:team/web')).toBe('')
  expect(key('ssh://host.example:2222/team/Web')).not.toEqual(key('https://host.example:2222/team/Web'))
  expect(key('https://git.example.org/team/web.git?token=secret')).toBe(key(remote))
  expect(key('C:\\team\\web')).toBe('')
  expect(mapCloudProject({ id: 2, canonical_remote: 'https://me:secret@git.example.org/team/web?token=secret' }).directories[0].path).toEqual(remote)
})
