import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useTeamStore as team } from '../../lib/cloud/team-store'
import { useWorkspace as ws } from '../../lib/workspace-store'
import { Desk, type Requirement, type Workspace } from '../../lib/mygo'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { Tracker } from '../../lib/mygo-tracker'
import { changeBinding, resolveCloudLocalBindings, readChoice } from '../../lib/cloud/local-git-bridge'
import { mapCloudDelivery, mapCloudProject } from '../../lib/cloud/workspace-mapper'
import { checkRelease, needsReleaseConfirm } from '../../lib/release-check'
import { applyGit, reviewGit } from '../../lib/git-operations'
import { beginGitCheck, publishGitChecks, useGitChecks } from '../../lib/git-checks'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const remote = 'https://git.example.org/Org/app'
const entries = [1, 2].map((id) => ({
  directory: { id, projectId: 11, path: '/sample/' + id, remote },
  identity: 'copy-' + id,
  branch: 'main',
  issue: '',
  projectName: 'app',
}))
const projects = [
  { id: 4, canonicalRemote: remote },
  { id: 5, canonicalRemote: 'https://git.example.org/Org/api' },
]
async function load() {
  const rows = await resolveCloudLocalBindings(team.getState().activeTeamId, projects, true)
  const items = projects.map((p) =>
    mapCloudProject(
      { id: p.id, name: 'project ' + p.id, canonical_remote: p.canonicalRemote },
      rows.get(p.id)?.match,
      rows.get(p.id),
    ),
  )
  const map = new Map(items.map((p) => [p.id, p]))
  const deliveries = items.map((p) => mapCloudDelivery({ project_id: p.id, base_branch: 'main', branch: 'main' }, map))
  const requirements = [{ id: 1, title: 'R', state: 'done', projects: deliveries }] as Requirement[]
  ws.setState({ data: { projects: items, requirements, versions: [] } as unknown as Workspace })
  return { items, requirements, deliveries }
}
beforeEach(() => {
  const map = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: { getItem: (k: string) => map.get(k), setItem: (k: string, v: string) => map.set(k, v) },
  })
  team.setState({
    activeTeamId: 1,
    user: { id: 'a', email: '', name: 'QA' },
    teams: [1, 2].map((id) => ({ id, name: 'Team', role: 'owner', source: 'cloud', issuePrefix: 'T' })),
  })
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  vi.spyOn(GitOps, 'localRepositories').mockResolvedValue(entries)
  vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
it('keeps a selection scoped to account and team and rejects changed checkouts before writing', async () => {
  const { items } = await load()
  expect(items[0].gitBinding?.state).toBe('ambiguous')
  await changeBinding(items[0], entries[1])
  const { deliveries } = await load()
  expect(deliveries[0].directoryId).toBe(2)
  vi.spyOn(GitOps, 'reviewGit').mockResolvedValue({ token: 't', snapshot: { branch: 'main' } as GitSnapshot })
  const apply = vi.spyOn(GitOps, 'applyGit')
  const ticket = await reviewGit(deliveries[0], 'main')
  vi.mocked(GitOps.localRepositories).mockResolvedValue([entries[0]])
  await expect(applyGit(ticket, 'checkout', 'refs/heads/feat')).rejects.toThrow()
  const gone = await load()
  expect(gone.items[0].gitBinding?.state).toBe('stale')
  expect(gone.deliveries[0].directoryId).toBe(0)
  const moved = { ...entries[1], identity: 'reimported', directory: { ...entries[1].directory, path: '/renamed' } }
  vi.mocked(GitOps.localRepositories).mockResolvedValue([entries[0], moved])
  expect((await load()).items[0].gitBinding?.state).toBe('stale')
  await changeBinding(gone.items[0], moved)
  expect((await load()).deliveries[0].path).toBe('/renamed')
  vi.mocked(GitOps.localRepositories).mockResolvedValue([entries[0]])
  await changeBinding(gone.items[0], 'off')
  expect((await load()).items[0].gitBinding?.state).toBe('off')
  team.setState({ activeTeamId: 2 })
  expect(readChoice(2, 4)).toBeUndefined()
  team.setState({ activeTeamId: 1, user: { id: 'b', name: 'QA', email: '' } })
  expect(readChoice(1, 4)).toBeUndefined()
  team.setState({ user: { id: 'a', name: 'QA', email: '' } })
  expect(readChoice(1, 4)).toEqual({ mode: 'off' })
  await changeBinding(gone.items[0], 'auto')
  expect((await load()).items[0].gitBinding?.state).toBe('auto')
  await expect(applyGit(ticket, 'checkout')).rejects.toThrow()
  expect(apply).not.toHaveBeenCalled()
})
it('GIT-06 uses only bound directory reads for mixed coverage and never routes a cloud version to SQLite', async () => {
  vi.mocked(GitOps.localRepositories).mockResolvedValue([entries[0]])
  const { requirements } = await load()
  const local = vi.spyOn(Tracker, 'deliveryGit')
  const overview = vi.spyOn(GitOps, 'gitOverview')
  const status = vi
    .spyOn(GitOps, 'inspectGit')
    .mockResolvedValue({ directoryId: 1, branch: 'main', head: 'aa', issue: '' } as GitSnapshot)
  vi.spyOn(GitOps, 'checkDelivery').mockResolvedValue({
    unmergedCount: 0,
    unmergedBase: 'origin/main',
    fetchedAt: '',
    issue: '',
    directoryId: 1,
    group: 'frontend',
    requirementId: 0,
  })
  const result = await checkRelease(1, requirements)
  expect(result.checks.map((x) => x.state)).toEqual(['passed', 'unchecked'])
  expect(needsReleaseConfirm(result)).toBe(true)
  status.mockRejectedValueOnce(new Error('本机读取失败'))
  expect((await checkRelease(1, requirements)).checks[0].state).toBe('failed')
  status.mockResolvedValueOnce({ directoryId: 1, branch: 'main', head: 'aa', staged: 1 } as GitSnapshot)
  expect((await checkRelease(1, requirements)).checks[0].state).toBe('risk')
  expect(local).not.toHaveBeenCalled()
  expect(overview).not.toHaveBeenCalled()
})
it('rejects old check responses and same-number writes across team changes', () => {
  const a = beginGitCheck(),
    b = beginGitCheck()
  const row = { branch: 'current', directoryId: 1 } as GitSnapshot
  publishGitChecks(b, [row])
  publishGitChecks(a, [{ ...row, branch: 'old' }])
  expect(useGitChecks.getState().checks[1]?.status.branch).toBe('current')
  team.setState({ activeTeamId: 2 })
  publishGitChecks(b, [row])
  expect(useGitChecks.getState().checks).toEqual({})
})
