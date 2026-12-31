import { execFileSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { GitOps } from '@/lib/mygo-git'
import type { Requirement } from '@/lib/mygo'
import { checkRelease, needsReleaseConfirm } from '@/lib/release-check'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

it('G5 runs the native reviewed delivery flow against a disposable bare remote, then checks actual evidence', async () => {
  const raw = execFileSync('go', ['test', '-count=1', '-v', '-run', '^TestGitDeliveryRoundTrip$', './internal/desktop/git'], {
    encoding: 'utf8',
    timeout: 120000,
  })
  const result = JSON.parse(raw.split('GIT_FLOW ')[1].split('\n')[0])
  expect(result.actual).toBe(result.commit)
  expect(result.snapshot.head).toBe(result.commit)
  expect(result.target).toBe('refs/heads/review/退款')
  expect(result.files).toEqual(['ide.txt', 'review me.txt'])
  expect(result.snapshot.untracked).toBe(1)
  vi.spyOn(GitOps, 'inspectGit').mockResolvedValue(result.snapshot)
  vi.spyOn(GitOps, 'checkDelivery').mockResolvedValue(result.delivery)
  const req = {
    id: 1,
    key: 'RM-1',
    state: 'done',
    versionId: 1,
    projects: [
      {
        projectName: '支付',
        group: 'frontend',
        state: 'done',
        projectId: 1,
        directoryId: result.snapshot.directoryId,
        branch: result.source,
        baseBranch: 'main',
        pushTarget: 'refs/remotes/origin/review/退款',
        conflicts: [],
      },
    ],
  }
  const facts = await checkRelease(1, [req as unknown as Requirement])
  expect(facts.unmerged).toBe(1)
  expect(facts.dirtyProjects).toBe(1)
  expect(facts.checks[0].state).toBe('risk')
  expect(needsReleaseConfirm(facts)).toBe(true)
  console.log(
    JSON.stringify({
      source: result.source,
      commit: result.commit,
      destination: result.target,
      remote: result.actual,
      files: result.files,
      remaining: result.remaining,
      checks: facts.checks,
    }),
  )
}, 130000)
