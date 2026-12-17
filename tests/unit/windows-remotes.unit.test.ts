import { expect, it } from 'vitest'
import { displayRemote, normalizeGitRemote, sharedRemote } from '../../lib/cloud/git-remote'
import { buildDirectoryIndex, resolveProject } from '../../lib/cloud/git-resolution'

it.each(['C:\\Projects\\Railmark', 'C:/Projects/Railmark', 'D:\\研发项目\\支付系统', '\\\\server\\share\\project',
  '//server/share/project', 'C:repo', 'file:///C:/src', '\\\\?\\C:\\src'])('keeps %s local', (remote) => {
  expect(displayRemote(remote)).toBe('')
  expect(normalizeGitRemote(remote)).toBe('')
  expect(() => sharedRemote(remote)).toThrow()
  const index = buildDirectoryIndex([{ directory: { path: 'C:/src', id: 1, projectId: 4, remote },
    projectName: '项目', identity: 'copy', branch: 'main', issue: '' }])
  expect(resolveProject(remote, index).match).toBeUndefined()
})
