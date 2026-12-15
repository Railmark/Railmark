import { expect, it, vi } from 'vitest'
import type { Requirement } from '../../lib/mygo'
import { Tracker } from '../../lib/mygo-tracker'
import { checkRelease, needsReleaseConfirm } from '../../lib/release-check'

vi.mock('../../lib/workspace-adapter', () => ({ isLocalGitAvailable: () => true }))
vi.mock('../../lib/mygo', () => ({
  Desk: { gitOverview: async () => [{ directoryId: 10, issue: '' }] },
}))

const requirement = {
  id: 1, state: 'done',
  projects: [{
    projectId: 2, directoryId: 10, group: 'frontend', state: 'done',
    branch: 'feature/x', baseBranch: 'main', pushTarget: '',
  }],
} as Requirement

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
