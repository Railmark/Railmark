import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useTeamStore } from '../../lib/cloud/team-store'
import { resolveCloudLocalBindings } from '../../lib/cloud/local-git-bridge'
import { mapCloudProject, mapCloudDelivery } from '../../lib/cloud/workspace-mapper'
import { Desk, type Workspace } from '../../lib/mygo'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { ProjectDetail } from '../../components/workspace/project/project-detail'
import { ReleaseCheckDialog } from '../../components/workspace/version/release-check-dialog'
import { GitPanelContent } from '../../components/workspace/git/git-panel-content'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
const remote = 'https://git.example.org:8443/Payments/Web.git'
const entries = ['main', 'feature/refund'].map((branch, i) => ({
  directory: { id: i + 1, path: ['/work/payments', '/work/refund-review'][i], projectId: 4, remote },
  projectName: '支付前端',
  branch,
  identity: 'repo' + i,
  issue: '',
}))
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const shot = async (name: string) => {
  await document.fonts.ready
  if (name === 'partial-320') {
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === 1)
        .map((a) => a.finished),
    )
    await expect.poll(() => getComputedStyle(document.querySelector('[role=alertdialog]')!).opacity).toBe('1')
  }
  await page.screenshot({ path: '../../.vitest/git-review/' + name + '.png' })
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
}
function Detail() {
  const data = useWorkspace((s) => s.data)!
  return (
    <div style={{ padding: '16px', maxWidth: '1270px', margin: 'auto' }}>
      <ProjectDetail
        project={data.projects[0]}
        versions={data.versions}
        requirements={data.requirements}
        backLabel="项目库"
        onBack={vi.fn()}
        onAddDirectory={vi.fn()}
        onRename={vi.fn()}
        onRequirement={vi.fn()}
        onGit={vi.fn()}
        importing={false}
      />
    </div>
  )
}
it('GIT-08 仓库候选、失效、明确不绑定与恢复，逐个核对发布风险', async () => {
  const projects = [
    { id: 10, canonicalRemote: remote },
    { id: 11, canonicalRemote: remote + '/other' },
  ]
  useTeamStore.setState({
    initialized: true,
    activeTeamId: 2,
    user: { id: 'qa', name: '测试', email: '' },
    teams: [{ id: 2, name: '支付研发', role: 'owner', source: 'cloud', issuePrefix: 'RM' }],
  })
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
  const catalog = vi.spyOn(GitOps, 'localRepositories').mockResolvedValue(entries)
  const reload = async () => {
    const result = await resolveCloudLocalBindings(2, projects, true)
    const mapped = projects.map((p) =>
      mapCloudProject(
        { id: p.id, name: p.id === 10 ? '支付前端' : '退款接口', canonical_remote: p.canonicalRemote },
        result.get(p.id)?.match,
        result.get(p.id),
      ),
    )
    const links = mapped.map((project) =>
      mapCloudDelivery(
        { project_id: project.id, group_name: 'frontend', branch: 'main', base_branch: 'main' },
        new Map(mapped.map((p) => [p.id, p])),
      ),
    )
    useWorkspace.setState({
      data: {
        projects: mapped,
        versions: [{ id: 1, name: 'V1.9', state: 'open' }],
        requirements: [
          {
            id: 1,
            versionId: 1,
            state: 'done',
            title: '退款失败允许重试',
            key: 'RM-248',
            projects: links,
            labels: [],
            priority: 'medium',
          },
        ],
      } as unknown as Workspace,
    })
  }
  useWorkspace.setState({ reload })
  await reload()
  await page.viewport(1440, 900)
  const screen = await render(<Detail />)
  await expect.element(page.getByText('多个副本，待选择')).toBeVisible()
  await expect.element(page.getByText('feature/refund', { exact: true })).toBeVisible()
  await expect.element(button('查看 Git')).not.toBeInTheDocument()
  await shot('options-1440')
  await button(/绑定.*refund-review/).click()
  await expect.element(button('查看 Git')).toBeVisible()
  expect(useWorkspace.getState().data?.projects[0].directories[0].id).toBe(2)
  document.documentElement.classList.add('dark')
  document.documentElement.dataset.palette = 'linear-dark'
  await page.viewport(1280, 720)
  await expect.element(page.getByText('当前分支 · feature/refund')).toBeVisible()
  await shot('manual-1280')
  catalog.mockResolvedValue([entries[0]])
  await button('重新检查').click()
  await expect.element(page.getByText('绑定已失效')).toBeVisible()
  await expect.element(page.getByText(/refund-review/).first()).toBeVisible()
  await expect.element(button('查看 Git')).not.toBeInTheDocument()
  await page.viewport(390, 844)
  await shot('stale-390')
  await button('不绑定本机目录').click()
  await expect.element(page.getByText('已选择不绑定')).toBeVisible()
  await shot('off-390')
  await button('恢复自动匹配').click()
  await expect.element(page.getByText('自动匹配')).toBeVisible()
  await page.viewport(320, 700)
  await shot('auto-320')
  await screen.unmount()
  vi.spyOn(GitOps, 'inspectGit').mockResolvedValue({ directoryId: 1, branch: 'main', head: 'a' } as GitSnapshot)
  vi.spyOn(GitOps, 'checkDelivery').mockResolvedValue({
    group: 'frontend',
    requirementId: 1,
    directoryId: 1,
    issue: '',
    unmergedCount: 0,
    unmergedBase: 'origin/main',
    fetchedAt: '',
  })
  const release = await render(<ReleaseCheckDialog versionId={1} name="V1.9" onDone={vi.fn()} />)
  await expect.element(page.getByText(/检查通过/)).toBeVisible()
  await expect.element(page.getByText(/未检查.*未匹配/)).toBeVisible()
  await shot('partial-320')
  await release.unmount()
  document.documentElement.classList.remove('dark')
  document.documentElement.dataset.palette = 'github-light'
  await page.viewport(1280, 720)
  const snapshot = {
    directoryId: 1,
    branch: 'main',
    head: 'a',
    checkedAt: new Date().toISOString(),
    issue: '',
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    upstream: '',
    remote,
    branches: [{ ref: 'refs/heads/main', name: 'main', remote: false }],
    commits: [],
    releaseCommits: [],
  } as unknown as GitSnapshot
  vi.spyOn(GitOps, 'reviewGit').mockResolvedValue({ snapshot, token: 'new' })
  const write = vi.spyOn(GitOps, 'applyGit').mockRejectedValue(new Error('仓库已变化，请重新核对'))
  await render(
    <div style={{ height: 600 }}>
      <GitPanelContent
        request={{ directoryId: 1, projectId: 10, path: '/work/payments', name: '支付前端' }}
        maximized={false}
        onMaximize={vi.fn()}
        onClose={vi.fn()}
        onProject={vi.fn()}
        onConflict={vi.fn()}
      />
    </div>,
  )
  await expect.element(page.getByText(/RM-248/).first()).toBeVisible()
  await shot('panel-1280')
  await button('刷新 Git').click()
  await expect.element(page.getByText(/仓库已变化/).first()).toBeVisible()
  expect(write).toHaveBeenCalledTimes(1)
  await button('重新核对本地状态').click()
  await expect.poll(() => vi.mocked(GitOps.reviewGit).mock.calls.length).toBeGreaterThan(1)
  expect(write).toHaveBeenCalledTimes(1)
}, 30000)

it('R3 ambiguous SCP requires a second confirmation even for the matching spelling', async () => {
  const { CloudLocalBindCard } = await import('../../components/workspace/project/cloud-local-bind-card')
  const stored = 'git@forge.example:/Srv/%E9%A1%B9%E7%9B%AE.git'
  const rows = entries.map((r,i)=>({...r,directory:{...r.directory,remote:i?stored:'git@forge.example:/Srv/项目.git'}}))
  useTeamStore.setState({activeTeamId:2})
  vi.spyOn(Desk,'selectSpace').mockResolvedValue()
  const configure=vi.spyOn(GitOps,'configureGit').mockResolvedValue()
  vi.spyOn(GitOps,'localRepositories').mockResolvedValue(rows)
  const load = async ()=>(await resolveCloudLocalBindings(2,[{id:85,canonicalRemote:stored}],true)).get(85)
  const project=mapCloudProject({id:85,canonical_remote:stored},undefined,await load())
  const reload=vi.fn().mockResolvedValue(undefined)
  useWorkspace.setState({reload})
  await render(<CloudLocalBindCard project={project}/>)
  await expect.element(page.getByText('远端地址待核对'),{timeout:1200}).toBeVisible()
  await button(/绑定.*refund-review/).click()
  expect(reload).not.toHaveBeenCalled()
  expect(configure.mock.calls.at(-1)?.[3]).toEqual([])
  await button('确认使用此目录').click()
  await expect.poll(()=>reload.mock.calls.length).toBe(1)
  expect((await load())?.match?.identity).toBe('repo1')
})
