import { afterEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectGit } from '../../components/workspace/project/project-git'
import { GitPanelContent } from '../../components/workspace/git/git-panel-content'
import { GitOps, type GitSnapshot, type GitWorktreeFile } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { useTeamStore } from '../../lib/cloud/team-store'
import { resetChecks } from '../../lib/git-checks'
import { makeProject, makeDelivery, makeReq } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const btn = (name: RegExp | string) => page.getByRole('button', { name, exact: typeof name === 'string' })
const project = makeProject(1, '支付服务')
const dir = project.directories[0]
const branch = 'feature/refund/订单明细与跨境支付状态核对-iteration-2026-12'
const delivery = { ...makeDelivery(1, '支付服务'), path: dir.path, branch }
const item = makeReq({ id: 1, versionId: 0, title: '核对退款状态', projects: [delivery] })
const team = useTeamStore.getState(),
  ws = useWorkspace.getState()
const old = 'a'.repeat(40),
  next = 'b'.repeat(40)
const row = (path: string, indexStatus = '', worktreeStatus = 'M'): GitWorktreeFile => ({
  path,
  indexStatus,
  worktreeStatus,
  untracked: false,
  conflicted: false,
})
const capture = async (label: string) => {
  await document.fonts.ready
  if (label.startsWith('commit-')) {
    const dialog = page.getByRole('dialog')
    await expect.element(dialog).toBeVisible()
    if (label === 'commit-failure') {
      await expect.element(dialog.getByText(/索引已变化/)).toBeVisible()
      await expect.element(dialog.getByText('ide.ts')).not.toBeInTheDocument()
    } else await expect.element(dialog.getByText('ide.ts')).toBeVisible()
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    for (let node: Element | null = dialog.element(); node; node = node.parentElement) {
      await Promise.allSettled(
        node
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === 1)
          .map((a) => a.finished),
      )
      expect(getComputedStyle(node).opacity).toBe('1')
    }
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  await page.screenshot({ path: '../../.vitest/foundation/' + label + '.png' })
}
afterEach(() => {
  useTeamStore.setState(team)
  useWorkspace.setState(ws)
  resetChecks()
  document.documentElement.classList.remove('dark')
  document.documentElement.dataset.palette = 'github-light'
})
async function setup(full: boolean) {
  useTeamStore.setState({ activeTeamId: 1, teams: [] })
  useWorkspace.setState({
    data: {
      projects: [project],
      requirements: [item],
      versions: [],
      lastVersionId: 0,
      projectGrouping: false,
      versionSortMode: 'custom',
    },
  })
  let files = [row('src/退款说明.ts', 'M'), row('src/订单.ts'), row('docs/核对 清单.md'), row('ide.ts', 'A', '')]
  let seq = 0,
    committed = false
  const review = async () => ({
    token: String(++seq),
    snapshot: {
      directoryId: 10,
      branch,
      head: committed ? next : old,
      upstream: '',
      issue: '',
      commits: [],
      releaseCommits: [],
      remote: 'https://github.com/example/web',
      checkedAt: new Date().toISOString(),
      branches: [{ name: branch, ref: 'refs/heads/' + branch, remote: false }],
      staged: files.filter((f) => f.indexStatus).length,
      unstaged: files.filter((f) => f.worktreeStatus).length,
      untracked: 0,
      conflicted: 0,
      inProgressOp: '',
      stashCount: 0,
    } as unknown as GitSnapshot,
  })
  vi.spyOn(GitOps, 'reviewGit').mockImplementation(review)
  vi.spyOn(GitOps, 'reviewDeliveryGit').mockImplementation(review)
  vi.spyOn(GitOps, 'worktreeFiles').mockImplementation(async () => files)
  vi.spyOn(GitOps, 'worktreeFilePatch').mockImplementation(async (_id, _path, _u, staged) => ({
    patch:
      'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+' +
      (staged ? 'index-only' : 'working-only') +
      '\n',
    issue: '',
  }))
  vi.spyOn(GitOps, 'stagePaths').mockImplementation(async (_token, paths, undo) => {
    files = files.map((f) => (paths.includes(f.path) ? row(f.path, undo ? '' : 'M', undo ? 'M' : '') : f))
  })
  vi.spyOn(GitOps, 'prepareCommit').mockImplementation(async () => ({
    token: 'commit',
    files: files.filter((f) => f.indexStatus).map((f) => f.path),
    branch,
    head: old,
    committer: '李悦 <ops@example.invalid>',
    author: '林川 <dev@example.invalid>',
  }))
  vi.spyOn(GitOps, 'applyGit')
    .mockRejectedValueOnce(new Error('索引已变化，请重新核对'))
    .mockImplementation(async () => {
      committed = true
      files = files.filter((f) => f.worktreeStatus).map((f) => row(f.path))
      return next
    })
  await render(
    full ? (
      <ProjectGit project={project} onEdit={vi.fn()} onDirectory={vi.fn()} onClose={vi.fn()} onRequirement={vi.fn()} />
    ) : (
      <div style={{ height: '90dvh' }}>
        <GitPanelContent
          request={{ requirementId: 1, directoryId: 10, name: project.name, path: dir.path, delivery }}
          onClose={vi.fn()}
          onConflict={vi.fn()}
          onProject={vi.fn()}
          maximized={false}
          onMaximize={vi.fn()}
        />
      </div>
    ),
  )
  await page.getByRole('tab', { name: /未提交改动/ }).click()
}
it('G4 project checks the entire index, previews both sides and recovers a failed commit', async () => {
  await page.viewport(1280, 720)
  await setup(true)
  await expect.element(btn('暂存 src/订单.ts'), { timeout: 1600 }).toBeVisible()
  await btn('修改 src/退款说明.ts').click()
  await expect.element(page.getByText('working-only')).toBeVisible()
  await page.getByRole('tab', { name: '已暂存' }).click()
  await expect.element(page.getByText('index-only')).toBeVisible()
  await capture('project-diff-light')
  await userEvent.keyboard('{Escape}')
  await page.getByRole('checkbox', { name: '选择 src/订单.ts' }).click()
  await page.getByRole('checkbox', { name: '选择 docs/核对 清单.md' }).click()
  await btn('暂存所选 2').click()
  await expect.element(btn('取消暂存 src/订单.ts')).toBeVisible()
  expect(GitOps.stagePaths).toHaveBeenCalledTimes(1)
  await btn('取消暂存 src/订单.ts').click()
  await expect.element(btn('暂存 src/订单.ts')).toBeVisible()
  await btn('核对提交').click()
  const dialog = page.getByRole('dialog')
  await expect.element(dialog.getByText('ide.ts')).toBeVisible()
  await expect.element(dialog.getByText('src/订单.ts')).not.toBeInTheDocument()
  await page.getByLabelText('提交说明').fill('修复退款明细')
  await expect.element(dialog.getByText(/提交者 李悦/)).toBeVisible()
  await capture('commit-light')
  await btn('提交到本地').click()
  await expect.element(page.getByText(/索引已变化/).first()).toBeVisible()
  await expect.element(page.getByLabelText('提交说明')).toHaveValue('修复退款明细')
  await capture('commit-failure')
  await btn('重新核对').click()
  await btn('提交到本地').click()
  await expect.element(page.getByText(new RegExp(next)).first()).toBeVisible()
  expect(vi.mocked(GitOps.applyGit).mock.calls.map((c) => c[1].kind)).toEqual(['commit', 'commit'])
}, 20000)
it('G4 requirement entry supports keyboard staging in a narrow dark window', async () => {
  document.documentElement.classList.add('dark')
  document.documentElement.dataset.palette = 'linear-dark'
  await page.viewport(840, 590)
  await setup(false)
  const control = btn('暂存 src/订单.ts')
  await expect.element(control, { timeout: 1600 }).toBeVisible()
  control.element().focus()
  await userEvent.keyboard('{Enter}')
  await expect.element(btn('取消暂存 src/订单.ts')).toBeVisible()
  await capture('delivery-dark')
  await btn('核对提交').click()
  await expect.element(page.getByRole('dialog').getByText('ide.ts')).toBeVisible()
  await page.viewport(390, 844)
  await capture('commit-narrow-dark')
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  expect(GitOps.applyGit).not.toHaveBeenCalled()
}, 15000)

it('G3 version facts update when Git operations refresh the same directory', async () => {
  const { useVersionGitOverview } = await import('../../components/workspace/version/use-version-git-overview')
  let staged = 1
  useTeamStore.setState({ activeTeamId: 1, teams: [] })
  useWorkspace.setState({
    data: {
      projects: [project],
      requirements: [item],
      versions: [],
      lastVersionId: 0,
      projectGrouping: false,
      versionSortMode: 'custom',
    },
  })
  vi.spyOn(GitOps, 'inspectGit').mockImplementation(
    async () => ({ directoryId: 10, branch, head: old, staged }) as GitSnapshot,
  )
  vi.spyOn(GitOps, 'checkDelivery').mockResolvedValue({
    directoryId: 10,
    requirementId: 1,
    group: 'frontend',
    issue: '',
    unmergedBase: 'origin/main',
    unmergedCount: 0,
    fetchedAt: '',
  })
  function Summary() {
    const { facts } = useVersionGitOverview(1, [{ ...item, versionId: 1 }], true)
    return <output>改动项目 {facts?.dirtyProjects}</output>
  }
  await render(<Summary />)
  await expect.element(page.getByText('改动项目 1')).toBeVisible()
  staged = 0
  window.dispatchEvent(new CustomEvent('railmark:git-changed', { detail: 10 }))
  await expect.element(page.getByText('改动项目 0'), { timeout: 1500 }).toBeVisible()
})
