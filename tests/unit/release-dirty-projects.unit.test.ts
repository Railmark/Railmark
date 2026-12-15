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

it.each(['staged', 'unstaged', 'untracked'])('warns once per project about %s changes', async field => {
  const projects = [requirement.projects[0], { ...requirement.projects[0], directoryId: 11 }]
  overview.mockResolvedValueOnce(projects.map(({ directoryId }) => ({ directoryId, issue: '', [field]: 1 })))
  vi.spyOn(Tracker, 'deliveryGit').mockResolvedValue([])

  const facts = await checkRelease(1, [{ ...requirement, projects }])
  expect(needsReleaseConfirm(facts)).toBe(true)
  expect(facts.dirtyProjects).toBe(1)
  expect(facts.gitIssues).toBe(0)
})
