import { expect, it, vi } from 'vitest'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import type { Delivery, Requirement } from '../../lib/mygo'
import { checkRelease, needsReleaseConfirm } from '../../lib/release-check'
vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
function link(projectId: number, directoryId = projectId, group = 'frontend') {
  return {
    projectId,
    directoryId,
    projectName: 'p' + projectId,
    group,
    branch: 'main',
    state: 'done',
    path: 'repo' + directoryId,
    baseBranch: 'main',
    pushTarget: '',
    conflicts: [],
  } as Delivery
}
const req = (id: number, ...projects: Delivery[]) =>
  ({ id, key: 'R' + id, projects, versionId: 1, state: 'done' }) as Requirement
function fixture(dirty = false) {
  const status = vi
    .spyOn(GitOps, 'inspectGit')
    .mockImplementation(
      async (_, p, directoryId) => ({ directoryId, branch: 'main', head: 'aaa', staged: dirty ? 1 : 0 }) as GitSnapshot,
    )
  const check = vi.spyOn(GitOps, 'checkDelivery').mockImplementation(async (_, p, directoryId) => ({
    directoryId,
    group: 'frontend',
    requirementId: 0,
    unmergedCount: 0,
    unmergedBase: 'origin/main',
    issue: '',
    fetchedAt: '',
  }))
  return { status, check }
}
it('G3 #1 groups the same failure per directory, preserving detail and suppressing cascading errors', async () => {
  const { check, status } = fixture()
  check.mockRejectedValue(new Error('找不到目标分支'))
  const input = [req(1, link(1), link(1, 1, 'backend'))]
  const first = await checkRelease(1, input)
  expect(first.gitError).toContain('1 项')
  expect(first.checks).toHaveLength(2)
  expect(check).toHaveBeenCalledTimes(1)
  status.mockRejectedValue(new Error('目录不可读'))
  const failed = await checkRelease(1, input)
  expect(check).toHaveBeenCalledTimes(1)
  expect(failed.checks.every((row) => row.reason === '目录不可读')).toBe(true)
})
it('G3 #2 two dirty directories count once, retaining a separate failure', async () => {
  const { check } = fixture(true)
  const input = [req(1, link(5, 1), link(5, 2))]
  const result = await checkRelease(1, input)
  expect(result.dirtyProjects).toBe(1)
  expect(result.gitIssues).toBe(0)
  expect(needsReleaseConfirm(result)).toBe(true)
  check.mockRejectedValueOnce(new Error('目标不可读'))
  expect(await checkRelease(1, input)).toMatchObject({ gitIssues: 1, dirtyProjects: 1 })
})
it('G3 #3 five deliveries two projects plus merged, canceled and child issues', async () => {
  const { check } = fixture()
  check.mockImplementation(async (_, projectId, directoryId) => ({
    directoryId,
    group: '',
    requirementId: 0,
    unmergedBase: 'main',
    unmergedCount: projectId === 3 ? 0 : 1,
    issue: '',
    fetchedAt: '',
  }))
  const result = await checkRelease(1, [
    req(1, link(1), link(1, 1, 'backend'), link(2)),
    { ...req(2, link(2, 4), link(1, 5)), parentId: 1 },
    req(3, link(3)),
    { ...req(4, link(4, 6)), state: 'canceled' },
  ])
  expect(result.unmerged).toBe(2)
  expect(result.checks.filter((r) => r.unmerged)).toHaveLength(5)
  expect(result.checks).toHaveLength(6)
  expect(result.unmergedRequirements).toEqual([1])
})
