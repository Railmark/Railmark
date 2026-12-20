import { expect, it, vi } from 'vitest'
import { Desk } from '../../lib/mygo'
import { GitOps } from '../../lib/mygo-git'
import { startProfile } from '../../lib/cloud/desktop-profile'
import { gitScope, readChoice, saveChoice, listLocalDirectoriesForBinding } from '../../lib/cloud/local-git-bridge'
import { displayRemote, gitBindingKey, sharedRemote } from '../../lib/cloud/git-remote'
import { buildDirectoryIndex, choiceFor, resolveProject } from '../../lib/cloud/git-resolution'
import { useTeamStore } from '../../lib/cloud/team-store'
import { scopeKey } from '../../lib/cloud/scope'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const unicode = 'git@forge.example:/Srv/项目.git'
const encoded = 'git@forge.example:/Srv/%E9%A1%B9%E7%9B%AE.git'
const uri = 'ssh://git@forge.example/Srv/%E9%A1%B9%E7%9B%AE.git'
const row = {
  directory: { id: 1, projectId: 1, path: '/repo', remote: unicode },
  branch: 'main',
  identity: 'repo',
  issue: '',
  projectName: '测试',
}
it('G2 SCP literal percent survives storage and cannot borrow the Unicode binding', () => {
  expect(gitBindingKey(unicode)).toEqual(gitBindingKey(uri))
  expect(gitBindingKey(unicode)).not.toEqual(gitBindingKey(encoded))
  expect(gitBindingKey(encoded)).toEqual(gitBindingKey(uri.replaceAll('%', '%25')))
  const index = buildDirectoryIndex([row])
  for (const value of [unicode, encoded, uri]) {
    expect(gitBindingKey(displayRemote(sharedRemote(value)))).toBe(gitBindingKey(value))
    expect(resolveProject(value, index).state).toBe(value === encoded ? 'unmatched' : 'auto')
  }
  expect(resolveProject(encoded, index, choiceFor(row, unicode)).state).toBe('stale')
})
it('G2 A → B → A separates choices, scopes and cached inventories; legacy preferences cannot authorize a write', async () => {
  const map = new Map<string, string>()
  const localStorage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v) }
  vi.stubGlobal('window', { localStorage })
  const initial = useTeamStore.getState()
  useTeamStore.setState({
    activeTeamId: 7,
    teams: [{ id: 7, name: 'T', role: 'owner', source: 'cloud', issuePrefix: 'T' }],
    user: { id: 'qa', name: 'QA', email: '' },
  })
  const inventory = vi.spyOn(GitOps, 'localRepositories').mockResolvedValue([row])
  vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
  vi.spyOn(Desk, 'startProfile').mockImplementation(async (_, profile) =>
    JSON.stringify({ profile, teams: [{ spaceKey: profile + '1', id: 1 }] }),
  )
  try {
    await startProfile('open', 'a')
    const key = gitScope()
    map.set('railmark.git-choice.v2:' + scopeKey() + ':personal:7:5', JSON.stringify(choiceFor(row, unicode)))
    expect(resolveProject(unicode, buildDirectoryIndex([row]), readChoice(7, 5)).state).toBe('stale')
    saveChoice(7, 1, choiceFor(row, unicode))
    saveChoice(7, 2, { mode: 'off' })
    saveChoice(7, 3)
    await listLocalDirectoriesForBinding()
    await startProfile('open', 'b')
    expect(gitScope()).not.toBe(key)
    await listLocalDirectoriesForBinding()
    expect(inventory).toHaveBeenCalledTimes(2)
    expect(readChoice(7, 1)).toBeUndefined()
    saveChoice(7, 1, { mode: 'off' })
    saveChoice(7, 2)
    saveChoice(7, 3, choiceFor(row, unicode))
    await startProfile('open', 'a')
    expect(gitScope()).not.toBe(key)
    expect(readChoice(7, 1)).toEqual(choiceFor(row, unicode))
    expect(readChoice(7, 2)).toEqual({ mode: 'off' })
    expect(readChoice(7, 3)).toBeUndefined()
  } finally {
    useTeamStore.setState(initial)
    vi.unstubAllGlobals()
  }
})
