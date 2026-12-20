import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { GitSnapshot } from '../../lib/mygo-git'
import { makeProject } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const button = (name: string) => page.getByRole('button', { name, exact: true })

async function setup(changes: Partial<GitSnapshot>) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
  const { GitPanelContent } = await import('../../components/workspace/git/git-panel-content')
  const { GitOps } = await import('../../lib/mygo-git')
  const { useWorkspace } = await import('../../lib/workspace-store')
  const project = makeProject(21, '支付服务')
  const dir = project.directories[0]
  useWorkspace.setState({ data: {
    projects: [project], requirements: [], versions: [], lastVersionId: 0,
    projectGrouping: false, versionSortMode: 'custom',
  } })
  const snapshot = {
    directoryId: dir.id, head: 'b'.repeat(40), branch: 'feature/退款', remote: 'https://github.com/example/pay',
    branches: [], commits: [], releaseCommits: [], issue: '', checkedAt: new Date().toISOString(),
    staged: 0, unstaged: 0, untracked: 0, conflicted: 0, stashCount: 0, inProgressOp: '', ...changes,
  } as GitSnapshot
  vi.spyOn(GitOps, 'reviewGit').mockResolvedValue({ token: 'panel', snapshot })
  vi.spyOn(GitOps, 'comparison').mockRejectedValue(new Error('No tracking ref'))
  const apply = vi.spyOn(GitOps, 'applyGit').mockResolvedValue('')
  const show = () => render(
    <div style={{ height: 600 }}>
      <GitPanelContent request={{ directoryId: dir.id, projectId: project.id, path: dir.path, name: project.name }}
        onClose={vi.fn()} onConflict={vi.fn()} onProject={vi.fn()} maximized={false} onMaximize={vi.fn()} />
    </div>,
  )
  return { apply, show, snapshot, dir, GitOps }
}

it('keeps user file names and commit messages intact in English and distinguishes Stage from Stash', async () => {
  const { apply, show, snapshot, GitOps } = await setup({ staged: 1, unstaged: 1 })
  const path = 'src/提交说明.ts'
  vi.spyOn(GitOps, 'worktreeFiles').mockResolvedValue([
    { path, indexStatus: 'M', worktreeStatus: 'M', conflicted: false, untracked: false },
  ])
  vi.spyOn(GitOps, 'prepareCommit').mockResolvedValue({
    token: 'commit-only', files: [path], head: snapshot.head, branch: snapshot.branch,
    author: '作者 A', committer: '提交者 B',
  })
  await show()
  await expect.element(button('Stash changes')).toBeVisible()
  await page.getByRole('tab', { name: /Uncommitted/ }).click()
  await expect.element(button('Stage ' + path)).toBeVisible()
  await expect.element(button('Unstage ' + path)).toBeVisible()
  await button('Review commit').click()
  await expect.element(page.getByRole('dialog').getByText(path)).toBeVisible()
  await expect.element(page.getByText(/Commit all staged changes · 1 file$/)).toBeVisible()
  expect(apply).not.toHaveBeenCalled()
  const message = '修复退款 {0}'
  await page.getByLabelText('Message').fill(message)
  await button('Commit locally').click()
  await expect.poll(() => apply.mock.calls).toEqual([
    ['commit-only', { kind: 'commit', name: message, ref: '', force: false }],
  ])
})

it('pushes only after English confirmation using the reviewed source and target', async () => {
  const { apply, show, snapshot, dir, GitOps } = await setup({})
  vi.spyOn(GitOps, 'preparePush').mockResolvedValue({
    token: 'push-only', path: dir.path, remote: 'origin', address: snapshot.remote,
    source: snapshot.branch, target: snapshot.branch, head: snapshot.head,
  })
  await page.viewport(390, 844)
  await show()
  await button('Review push').click()
  await expect.element(page.getByText(snapshot.head, { exact: true })).toBeVisible()
  expect(apply).not.toHaveBeenCalled()
  await button('Confirm push').click()
  await expect.poll(() => apply.mock.calls).toEqual([
    ['push-only', { kind: 'push', name: snapshot.branch, ref: snapshot.branch, force: false }],
  ])
})

it('shows native abort restrictions in English without offering the unavailable operation', async () => {
  const { show, apply } = await setup({
    inProgressOp: 'merge', abortAllowed: false, abortIssue: '合并含自动储藏，请使用受信任的外部 Git 客户端处理中止',
  })
  await show()
  await expect.element(page.getByText(/This merge has an autostash/)).toBeVisible()
  await expect.element(button('Abort Merge')).not.toBeInTheDocument()
  expect(apply).not.toHaveBeenCalled()
})

it('opens and closes the repository details from the checked out branch', async () => {
  const { show, snapshot } = await setup({})
  await show()
  const disclosure = page.getByRole('button', { name: /^Checked out.*feature\/退款/ })
  await expect.element(disclosure, { timeout: 1800 }).toBeVisible()
  await disclosure.click()
  await expect.element(page.getByText(snapshot.remote), { timeout: 1500 }).toBeVisible()
  await disclosure.click()
  await expect.element(page.getByText(snapshot.remote)).not.toBeVisible()
})
