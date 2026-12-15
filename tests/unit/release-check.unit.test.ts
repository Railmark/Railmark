import { expect, it, vi } from 'vitest'
import type { Requirement } from '../../lib/mygo'
import { Tracker } from '../../lib/mygo-tracker'
import { checkRelease, needsReleaseConfirm } from '../../lib/release-check'

vi.mock('../../lib/workspace-adapter', () => ({ isLocalGitAvailable: () => true }))
const overview = vi.hoisted(() => vi.fn(async () => [{ directoryId: 10, issue: '' }]))
vi.mock('../../lib/mygo', () => ({
  Desk: { gitOverview: overview },
}))

const requirement = {
  id: 1, state: 'done',
  projects: [{
    projectId: 2, directoryId: 10, group: 'frontend', state: 'done',
    branch: 'feature/x', baseBranch: 'main', pushTarget: '',
  }],
} as Requirement

it.each([
  '本地找不到需求绑定分支 feature/x',
  '本地和 origin 都找不到目标合入分支 main',
  '无法计算相对目标分支的未合并提交',
  '',
])('checks release confirmation with delivery issue "%s" and a healthy repository', async issue => {
  vi.spyOn(Tracker, 'deliveryGit').mockResolvedValue([{
    requirementId: 1, directoryId: 10, group: 'frontend', issue,
    unmergedBase: issue ? '' : 'origin/main', unmergedCount: 0, fetchedAt: '',
  }])

  const facts = await checkRelease(1, [requirement])
  expect(needsReleaseConfirm(facts)).toBe(Boolean(issue))
  if (issue) expect(facts.gitError).toContain(issue)
  else expect(facts.gitError).toBe('')
})

it('reports the same branch failure once for two deliveries in one directory', async () => {
  const issue = '本地和 origin 都找不到目标合入分支 main'
  const projects = [requirement.projects[0], { ...requirement.projects[0], group: 'backend' }]
  vi.spyOn(Tracker, 'deliveryGit').mockResolvedValue(projects.map(({ directoryId, group }) => ({
    requirementId: 1, directoryId, group, issue, unmergedBase: '', unmergedCount: 0, fetchedAt: '',
  })))

  const facts = await checkRelease(1, [{ ...requirement, projects }])
  expect(facts.gitError).toBe(`1 个目录 Git 核对失败：${issue}`)
})

it.each(['staged', 'unstaged', 'untracked'])('warns once per project about %s changes', async field => {
  const projects = [requirement.projects[0], { ...requirement.projects[0], directoryId: 11 }]
  overview.mockResolvedValueOnce(projects.map(({ directoryId }) => ({ directoryId, issue: '', [field]: 1 })))
  vi.spyOn(Tracker, 'deliveryGit').mockResolvedValue([])

  const facts = await checkRelease(1, [{ ...requirement, projects }])
  expect(needsReleaseConfirm(facts)).toBe(true)
  expect(facts.dirtyProjects).toBe(1)
  expect(facts.gitIssues).toBe(0)
})

it('counts distinct unmerged projects across directories, groups and requirements', async () => {
  const link = requirement.projects[0]
  const projects = [link, { ...link, group: 'backend' }, { ...link, directoryId: 11 },
    { ...link, projectId: 3, directoryId: 12 }, { ...link, projectId: 4, directoryId: 13 }]
  const requirements = [{ ...requirement, projects }, { ...requirement, id: 2 }]
  vi.spyOn(Tracker, 'deliveryGit').mockResolvedValue(requirements.flatMap(item =>
    item.projects.map(({ directoryId, group }) => ({
      requirementId: item.id, directoryId, group, issue: '', unmergedBase: 'origin/main',
      unmergedCount: directoryId === 13 ? 0 : 1, fetchedAt: '',
    }))))

  const facts = await checkRelease(1, requirements)
  expect(facts.unmerged).toBe(2)
  expect(needsReleaseConfirm(facts)).toBe(true)
})
