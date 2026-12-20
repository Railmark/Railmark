import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectGit } from '../../components/workspace/project/project-git'
import { isDesktopRuntime } from '../../lib/cloud/runtime'
import { useTeamStore } from '../../lib/cloud/team-store'
import { resetChecks } from '../../lib/git-checks'
import { GitOps, type GitCommit, type GitSnapshot } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: vi.fn(() => true) }))
const project = makeProject(1, 'desktop')
project.directories.push({ id: 11, projectId: 1, remote: 'origin', path: '/repo/worktree' })
const link = makeDelivery(1, 'desktop')
const current = makeReq({ id: 1, versionId: 1, title: '分支导航', projects: [link] })
const props = { onRequirement: vi.fn(), onClose: vi.fn(), onEdit: vi.fn(), project, onDirectory: vi.fn() }
const workspace = useWorkspace.getState()
const team = useTeamStore.getState()

const commit = (hash: string, subject: string, parents = ''): GitCommit => ({
  hash, fullHash: hash.padEnd(40, '0'), subject, parents, author: '林青', date: '2026-12-17T12:00:00Z', body: '',
})
const commits = [
  commit('3333333', '合并设置项', '2222222 1111111'), commit('2222222', '新增主题入口', 'aaaaaaa'),
  commit('1111111', '改进分支搜索', 'aaaaaaa'), commit('aaaaaaa', '添加分支跳转'),
]
const snapshot: GitSnapshot = {
  directoryId: 10, branch: 'feat/ui', head: commits[0].fullHash, upstream: 'origin/feat/ui',
  issue: '', checkedAt: '2026-12-18T11:00:00Z', pushTarget: 'origin/feat/ui', trackingKnown: true,
  ahead: 2, behind: 0, staged: 0, unstaged: 1, untracked: 0, conflicted: 0, inProgressOp: '',
  remote: 'https://git.example.org/test/desktop', stashCount: 0, baseIssue: '', commits, moreCommits: false,
  historyIssue: '', releaseBase: commits[3].fullHash, releaseCommits: commits.slice(0, 3), moreRelease: false,
  branches: ['feat/ui', 'main'].map(name => ({ name, ref: 'refs/heads/' + name, remote: false })),
  branchesIssue: '', fetchError: '',
}
const button = (name: RegExp | string) => page.getByRole('button', { name, exact: typeof name === 'string' })

beforeEach(async () => {
  await page.viewport(1140, 900)
  vi.mocked(isDesktopRuntime).mockReturnValue(true)
  useTeamStore.setState({ teams: [], activeTeamId: 0 })
  useWorkspace.setState({
    data: {
      projects: [project], versions: [makeVersion({ id: 1, name: '冬季版' })], lastVersionId: 1,
      projectGrouping: false, versionSortMode: 'custom',
      requirements: [
        makeReq({ id: 2, title: '已完成需求', versionId: 1, projects: [link], state: 'done' }),
        makeReq({ id: 3, title: '其他仓库', versionId: 1, projects: [{ ...link, projectId: 3 }] }),
        current,
      ],
    },
  })
  vi.spyOn(GitOps, 'reviewGit').mockImplementation(async (_scope, _project, directoryId) =>
    ({ token: 'read-' + directoryId, snapshot: { ...snapshot, directoryId } }))
  vi.spyOn(GitOps, 'gitCommitFiles').mockResolvedValue({
    parent: commits[1].fullHash,
    files: ['index.ts', 'ui.ts'].map(path => ({ path, oldPath: '', status: 'M' })),
  })
  vi.spyOn(GitOps, 'gitFilePatch').mockResolvedValue({
    patch: 'diff --git a/ui.ts b/ui.ts\n--- a/ui.ts\n+++ b/ui.ts\n@@ -1 +1 @@\n-old\n+next\n',
    issue: '',
  })
  vi.spyOn(GitOps, 'applyGit').mockRejectedValue(new Error('浏览时不应执行 Git 变更'))
})
afterEach(() => {
  resetChecks()
  useTeamStore.setState(team)
  useWorkspace.setState(workspace)
})

it('reads a reviewed snapshot, follows selected commit and file, and previews a branch without checkout', async () => {
  vi.spyOn(GitOps, 'gitHistory').mockResolvedValue({ head: commits[3].fullHash, more: false, commits: commits.slice(3) })
  await render(<ProjectGit {...props} />)
  await expect.element(button(/合并设置项/)).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByText('next', { exact: true })).toBeVisible()
  const diff = getComputedStyle(document.querySelector('.diff-code')!)
  expect(diff.fontFamily).toContain('monospace')
  expect(diff.whiteSpace).toBe('pre-wrap')
  expect(GitOps.reviewGit).toHaveBeenCalledWith(expect.any(String), 1, 10, '/repo/desktop', 'main')
  expect(GitOps.gitFilePatch).toHaveBeenCalledWith(10, commits[0].fullHash, 0)
  expect(GitOps.gitFilePatch).toHaveBeenCalledTimes(1)
  await expect.poll(() => button('修改 index.ts').element().textContent).toContain('+1−1')
  await button(/分支导航/).click()
  expect(props.onRequirement).toHaveBeenCalledWith(current)
  await expect.element(button('目录关联需求，共 2 条')).toBeVisible()
  await button('修改 ui.ts').click()
  await expect.poll(() => vi.mocked(GitOps.gitFilePatch).mock.lastCall).toEqual([10, commits[0].fullHash, 1])
  await expect.poll(() => page.getByRole('heading', { name: /改动文件/ }).element().textContent).toContain('+2−2')
  await button(/合并设置项/).click()
  await userEvent.keyboard('{ArrowDown}{Enter}')
  await expect.poll(() => vi.mocked(GitOps.gitFilePatch).mock.lastCall).toEqual([10, commits[1].fullHash, 0])
  await userEvent.keyboard('{Escape}')
  await expect.element(button(/新增主题入口/)).toHaveFocus()
  await expect.element(page.getByRole('region', { name: '选中提交的详情' })).not.toBeInTheDocument()
  await button(/浏览 Git 分支/).click()
  await button('main').click()
  await expect.element(button(/返回本地检出/)).toBeVisible()
  await expect.element(button(/合并设置项/)).not.toBeInTheDocument()
  expect(GitOps.gitHistory).toHaveBeenCalledWith(10, 'refs/heads/main', 'main')
  await button(/返回本地检出/).click()
  await button(/提交范围/).click()
  await page.getByRole('option', { name: '相对基准' }).click()
  await expect.element(button(/添加分支跳转/)).not.toBeInTheDocument()
  expect(GitOps.applyGit).not.toHaveBeenCalled()
}, 20000)

it('switches repositories, clears old file selection and opens conflicts on a narrow screen', async () => {
  await page.viewport(360, 800)
  vi.mocked(GitOps.reviewGit).mockResolvedValueOnce({ snapshot, token: 'one' })
    .mockResolvedValueOnce({ snapshot: { ...snapshot, directoryId: 11, conflicted: 1 }, token: 'two' })
  vi.spyOn(GitOps, 'worktreeFiles').mockResolvedValue([
    { path: 'lib/tokens.ts', conflicted: true, untracked: false, indexStatus: 'U', worktreeStatus: 'U' },
  ])
  vi.spyOn(GitOps, 'worktreeFilePatch').mockResolvedValue({ patch: '', issue: '冲突尚未解决' })
  function Example() {
    const [directoryId, setDirectory] = useState(10)
    return <ProjectGit {...props} directoryId={directoryId} onDirectory={setDirectory} />
  }
  await render(<Example />)
  await expect.element(page.getByText('next', { exact: true })).toBeVisible()
  await button(/选择本地目录/).click()
  await page.getByRole('option', { name: '/repo/worktree' }).click()
  await expect.element(button('冲突 lib/tokens.ts')).toBeVisible()
  await expect.element(button(/分支导航/)).not.toBeInTheDocument()
  await button('冲突 lib/tokens.ts').click()
  await expect.element(page.getByText('冲突尚未解决')).toBeVisible()
  expect(GitOps.worktreeFilePatch).toHaveBeenCalledWith(11, 'lib/tokens.ts', false, false)
  expect(GitOps.applyGit).not.toHaveBeenCalled()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})

it('does not inspect an invalid directory, web session or disconnected cloud binding', async () => {
  const screen = await render(<ProjectGit {...props} directoryId={99} />)
  await expect.element(page.getByText('原目录已断开')).toBeVisible()
  vi.mocked(isDesktopRuntime).mockReturnValue(false)
  await screen.rerender(<ProjectGit {...props} />)
  await expect.element(page.getByText('网页端无法读取本机仓库')).toBeVisible()
  vi.mocked(isDesktopRuntime).mockReturnValue(true)
  useTeamStore.setState({
    user: { id: 'qa', name: '测试', email: '' }, activeTeamId: 3,
    teams: [{ id: 3, name: '测试空间', role: 'owner', issuePrefix: 'RM', source: 'cloud' }],
  })
  const bind = vi.fn()
  await screen.rerender(<ProjectGit {...props} onBind={bind} project={{ ...project, gitBinding: { state: 'stale' } }} />)
  await expect.element(page.getByText('绑定已失效')).toBeVisible()
  await button('返回项目目录').click()
  expect(bind).toHaveBeenCalled()
  await userEvent.keyboard('{Escape}')
  expect(props.onClose).toHaveBeenCalled()
  expect(GitOps.reviewGit).not.toHaveBeenCalled()
})
