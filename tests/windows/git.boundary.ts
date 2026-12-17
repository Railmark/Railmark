import { expect, it, vi } from 'vitest'
import { buildDirectoryIndex, resolveProject } from '../../lib/cloud/git-resolution'
import { displayRemote } from '../../lib/cloud/git-remote'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import type { Requirement } from '../../lib/mygo'
import { checkRelease, needsReleaseConfirm } from '../../lib/release-check'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const path = 'D:/研发项目/支付系统'
const absolute = 'git@intranet.example:/srv/project.git'
const relative = 'git@intranet.example:srv/project.git'

it.each([[absolute, relative], [relative, absolute]])('L: %s cannot silently select %s', (remote, other) => {
  const index = buildDirectoryIndex([{
    directory: { path, remote: other, projectId: 1, id: 1 }, identity: 'local', issue: '', branch: 'main', projectName: '支付',
  }])
  expect(resolveProject(remote, index).match).toBeUndefined()
  expect(displayRemote(remote)).toBe(remote)
})

it.each(['', 'main'])('M: missing binding or unresolved upstream requires review (%s)', async branch => {
  const requirements = [{ id: 1, title: '支付', state: 'done', projects: [{
    path, state: 'done', directoryId: 1, projectId: 1, group: 'frontend', baseBranch: 'main', branch,
  }] }] as Requirement[]
  vi.spyOn(GitOps, 'inspectGit').mockResolvedValue({
    directoryId: 1, head: 'abc', branch: 'main', upstream: branch ? 'origin/removed' : 'origin/main',
    trackingKnown: !branch, issue: '', ahead: 0, behind: 0,
  } as GitSnapshot)
  vi.spyOn(GitOps, 'checkDelivery').mockResolvedValue({
    directoryId: 1, group: 'frontend', requirementId: 1, unmergedCount: 0, unmergedBase: 'origin/main', issue: '', fetchedAt: '',
  })
  const result = await checkRelease(1, requirements)
  expect(result.checks[0].state).not.toBe('passed')
  expect(needsReleaseConfirm(result)).toBe(true)
})
