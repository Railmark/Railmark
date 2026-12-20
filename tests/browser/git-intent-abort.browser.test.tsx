import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { GitPanelContent } from '../../components/workspace/git/git-panel-content'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { makeDelivery, makeProject, makeReq } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

async function setup(entry: 'project' | 'delivery', operation: Partial<GitSnapshot>) {
  const project = makeProject(1, 'Git 验收')
  const directory = project.directories[0]
  const delivery = { ...makeDelivery(1, project.name), branch: 'main', path: directory.path }
  useWorkspace.setState({
    data: {
      requirements: [makeReq({ id: 7, title: '复核', versionId: 1, projects: [delivery] })],
      projects: [project], versions: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'custom',
    },
  })
  const head = 'a'.repeat(40)
  const snapshot = {
    directoryId: directory.id, branch: 'main', head, issue: '', checkedAt: new Date().toISOString(),
    staged: 0, unstaged: 0, conflicted: 1, untracked: 0, ahead: 0, behind: 0, stashCount: 0,
    branches: [{ ref: 'refs/heads/main', name: 'main', remote: false }],
    commits: [{
      hash: 'aaaaaaa', fullHash: head, subject: '原有提交记录',
      author: '测试', date: new Date().toISOString(), body: '', parents: '',
    }],
    releaseCommits: [],
    ...operation,
  } as GitSnapshot
  const review = vi.spyOn(GitOps, entry === 'project' ? 'reviewGit' : 'reviewDeliveryGit')
    .mockResolvedValue({ token: 'review-abort', snapshot })
  vi.spyOn(GitOps, 'worktreeFiles').mockResolvedValue([{
    path: 'conflict.txt', indexStatus: 'U', worktreeStatus: 'U', conflicted: true, untracked: false,
  }])
  vi.spyOn(GitOps, 'gitCommitFiles').mockResolvedValue({ parent: '', files: [] })
  const apply = vi.spyOn(GitOps, 'applyGit').mockResolvedValue('')
  const request = { directoryId: directory.id, projectId: project.id, path: directory.path, name: project.name }
  const callbacks = { onClose: vi.fn(), onConflict: vi.fn() }
  await page.viewport(900, 700)
  await render(<div style={{ height: 630 }}>
    {entry === 'project' ?
      <GitPanelContent request={request} {...callbacks} workspace={{
        directories: project.directories, onDirectory: vi.fn(), onEdit: vi.fn(), onRequirement: vi.fn(), onBind: vi.fn(),
      }} /> :
      <GitPanelContent request={{ ...request, delivery, requirementId: 7 }}
        {...callbacks} maximized={false} onProject={vi.fn()} onMaximize={vi.fn()} />}
  </div>)
  return { review, apply, snapshot }
}

const external = '无法安全核对恢复来源，请使用受信任的外部 Git 客户端处理中止'
const autostash = '合并含自动储藏，请使用受信任的外部 Git 客户端处理中止。'

for (const entry of ['project', 'delivery'] as const) {
  for (const [operation, label, reason] of [
    ['cherry-pick', '拣选', external], ['rebase', '变基', external],
    ['revert', '回退', external], ['merge', '合并', autostash],
  ]) {
    it('G8 ' + entry + ' keeps history available for ' + operation + ' without abort', async () => {
      const { apply } = await setup(entry, { inProgressOp: operation, abortAllowed: false, abortIssue: reason })
      await expect.element(page.getByText(new RegExp('当前正在进行' + label))).toBeVisible()
      await expect.element(page.getByText(reason, { exact: false })).toBeVisible()
      await expect.element(button('中止' + label)).not.toBeInTheDocument()
      await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
      await page.getByRole('tab', { name: '提交历史' }).click()
      await expect.element(page.getByText('原有提交记录').first(), { timeout: 2000 }).toBeVisible()
      expect(apply).not.toHaveBeenCalled()
      if (entry === 'delivery' && operation === 'cherry-pick') {
        await page.screenshot({ path: '../../.vitest/foundation/abort-unavailable.png' })
      }
    })
  }
  it('G8 ' + entry + ' uses the reviewed ticket only for a confirmed safe merge abort', async () => {
    const { review, apply, snapshot } = await setup(entry, { inProgressOp: 'merge', abortAllowed: true })
    await expect.element(button('中止合并'), { timeout: 2000 }).toBeVisible()
    await button('中止合并').click()
    await expect.element(button('确认中止合并')).toBeVisible()
    expect(apply).not.toHaveBeenCalled()
    if (entry === 'delivery') {
      await page.screenshot({ path: '../../.vitest/foundation/abort-merge.png' })
    }
    review.mockResolvedValue({ token: 'after-abort', snapshot: { ...snapshot, inProgressOp: '', abortAllowed: false } })
    await button('确认中止合并').click()
    await expect.poll(() => apply.mock.calls).toEqual([
      ['review-abort', { kind: 'abort', ref: 'merge', name: '', force: false }],
    ])
    await expect.element(button('中止合并')).not.toBeInTheDocument()
  })
}

it('G8 shows a stale native ticket rejection and clears the confirmation', async () => {
  const { apply, review, snapshot } = await setup('delivery', { inProgressOp: 'merge', abortAllowed: true })
  await button('中止合并').click()
  apply.mockRejectedValue(new Error('工作区已变化，请重新核对'))
  review.mockResolvedValue({
    token: 'new-review', snapshot: { ...snapshot, abortAllowed: false, abortIssue: autostash },
  })
  await button('确认中止合并').click()
  await expect.element(page.getByText('工作区已变化，请重新核对')).toBeVisible()
  await expect.element(button('中止合并')).not.toBeInTheDocument()
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
})
