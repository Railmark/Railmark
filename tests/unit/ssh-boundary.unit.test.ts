import { expect, it } from 'vitest'
import { sharedRemote, displayRemote, normalizeGitRemote } from '../../lib/cloud/git-remote'
import { buildDirectoryIndex, choiceFor, resolveProject } from '../../lib/cloud/git-resolution'

it('keeps the root slash in storage, display, matching and reviewed manual choices', () => {
  const root = 'git@forge.example:/Srv/项目.git'
  const relative = 'git@forge.example:Srv/项目.git'
  const saved = sharedRemote(root + '?access=secret')
  // SCP percent escapes are literal remote bytes. Check both spellings exactly.
  expect(saved).toBe('git@forge.example:/Srv/项目.git')
  const literal='git@forge.example:/Srv/%E9%A1%B9%E7%9B%AE.git'
  expect(sharedRemote(literal)).toBe(literal)
  expect(displayRemote(saved)).toBe(saved)
  expect(normalizeGitRemote(root)).not.toBe(normalizeGitRemote(relative))
  const row = { directory: { id: 1, projectId: 2, remote: root, path: 'D:/项目' },
    identity: 'a', branch: 'main', issue: '', projectName: '项目' }
  const index = buildDirectoryIndex([row])
  expect(resolveProject('ssh://git@forge.example/Srv/项目.git', index).state).toBe('auto')
  expect(resolveProject('ssh://git@forge.example/Srv/项目.git',
    buildDirectoryIndex([{ ...row, directory: { ...row.directory, remote: relative } }])).match).toBeUndefined()
  expect(resolveProject(saved, index).state).toBe('auto')
  expect(resolveProject(literal,index).state).toBe('unmatched')
  expect(resolveProject(relative, index, choiceFor(row, root)).state).toBe('stale')
})
