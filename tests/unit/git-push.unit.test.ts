import { expect, it } from 'vitest'
import { compareBranch, plannedTarget } from '../../lib/git-push'
import { buildCompareUrl } from '../../lib/git-remote-links'

it('G1 shows a comparison for the published name, not the local branch or unresolved legacy intent', () => {
  const remote = 'git@github.com:org/app.git'
  const refs = [{ ref: 'refs/remotes/origin/review/登录' }]
  const published = compareBranch('feature/a', 'refs/remotes/origin/review/登录', refs)
  expect(published).toBe('review/登录')
  expect(buildCompareUrl(remote, 'main', published)?.url).toContain('main...review/%E7%99%BB%E5%BD%95')
  expect(compareBranch('feature/a', 'origin/review/登录', refs)).toBe('')
  expect(compareBranch('feature/a', 'refs/heads/origin/review/登录', refs)).toBe('')
  expect(plannedTarget('refs/heads/feature/a', '')).toBe('feature/a')
  expect(plannedTarget('a', 'refs/heads/origin/a')).toBe('origin/a')
})
