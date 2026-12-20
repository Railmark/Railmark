import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Tracker } from '../../lib/mygo-tracker'
import { Desk } from '../../lib/mygo'
import { GitSummaryDialog } from '../../components/workspace/git/git-summary-dialog'
import { GitPanelContent } from '../../components/workspace/git/git-panel-content'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { makeDelivery, makeProject, makeReq } from './dashboard-fixture'
vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

const btn = (name: RegExp | string) => page.getByRole('button', { name, exact: typeof name === 'string' })
const head = 'a'.repeat(40)
const remote = 'https://github.com/example/web'
function setup(current: string, target: string, filtered = false, summary = false) {
  const project = makeProject(1, 'desktop')
  project.directories[0].remote = remote
  const delivery = {
    ...makeDelivery(1, 'desktop'),
    branch: 'feature/a',
    pushTarget: target,
    path: project.directories[0].path,
  }
  const item = makeReq({ id: 3, versionId: 1, title: '改进交付', projects: [delivery] })
  useWorkspace.setState({
    data: {
      requirements: [item],
      projects: [project],
      versions: [],
      lastVersionId: 0,
      projectGrouping: false,
      versionSortMode: 'custom',
    },
  })
  const snapshot = {
    directoryId: 10,
    branch: current,
    head,
    remote,
    upstream: 'origin/' + current,
    trackingKnown: true,
    ahead: 1,
    behind: 0,
    issue: '',
    branches: ['feature/a', 'feature/b'].map((name) => ({ name, ref: 'refs/heads/' + name, remote: false })),
    commits: [],
    releaseCommits: [],
    checkedAt: new Date().toISOString(),
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicted: 0,
    inProgressOp: '',
    stashCount: 0,
  } as unknown as GitSnapshot
  for (const method of ['reviewGit', 'reviewDeliveryGit'] as const)
    vi.spyOn(GitOps, method).mockResolvedValue({ snapshot, token: 'review' })
  vi.spyOn(GitOps, 'gitHistory').mockResolvedValue({ head, commits: [], more: false })
  vi.spyOn(GitOps, 'applyGit').mockResolvedValue('')
  vi.spyOn(GitOps, 'preparePush').mockResolvedValue({
    token: 'confirmation',
    path: delivery.path,
    address: remote,
    remote: 'origin',
    target: 'feature/a',
    head,
    source: current,
  })
  if (filtered) {
    const issue = 'LFS 仓库仅可查看历史和分支'
    vi.mocked(GitOps.reviewDeliveryGit).mockRejectedValue(new Error(issue))
    vi.spyOn(GitOps,'inspectGit').mockResolvedValue({...snapshot,issue})
  }
  if(summary){
    vi.spyOn(Tracker,'buildRequirementSummary').mockResolvedValue({markdown:'ready',title:'Summary'})
    vi.spyOn(Tracker,'gitBranches').mockResolvedValue(snapshot.branches)
    return render(<GitSummaryDialog requirementId={3} onClose={vi.fn()}/>)
  }
  return render(
    <div style={{ height: 550 }}>
      <GitPanelContent
        request={{ requirementId: 3, directoryId: 10, name: project.name, path: delivery.path, delivery }}
        onClose={vi.fn()}
        onConflict={vi.fn()}
        onProject={vi.fn()}
        maximized={false}
        onMaximize={vi.fn()}
      />
    </div>,
  )
}
it('G1 mismatched requirements cannot send a push even while browsing the bound branch', async () => {
  await setup('feature/b', 'feature/a')
  await expect.element(btn('切换到需求分支')).toBeVisible()
  const old = btn(/推送到 origin/)
  if (old.query()) await old.click()
  expect(GitOps.applyGit).not.toHaveBeenCalled()
  await expect.element(page.getByText(/检出分支与需求绑定不一致/)).toBeVisible()
})
it('G1 explicit legacy resolution requires a confirmation and uses the server destination', async () => {
  await page.viewport(390, 844)
  await setup('feature/a', 'origin/feature/a')
  await btn('核对推送').click()
  await btn('按远端跟踪引用解释').click()
  await expect.element(page.getByText(head)).toBeVisible()
  expect(GitOps.applyGit).not.toHaveBeenCalled()
  const dialog = page.getByRole('dialog')
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  for (let node: Element | null = dialog.element(); node; node = node.parentElement) {
    await Promise.allSettled(
      node
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getTiming().iterations === 1)
        .map((a) => a.finished),
    )
  }
  await page.screenshot({ path: '../../.vitest/foundation/push-narrow.png' })
  await btn('确认推送').click()
  await expect
    .poll(() => vi.mocked(GitOps.applyGit).mock.calls)
    .toEqual([['confirmation', { kind: 'push', name: 'feature/a', ref: 'feature/a', force: false }]])
})

it('R2 keeps branch browsing available without a write ticket', async () => {
  await setup('feature/a','feature/a',true)
  await expect.element(page.getByText(/仅可查看历史和分支/).first()).toBeVisible()
  await expect.element(btn('feature/b'), {timeout:1600}).toBeVisible()
  expect(page.getByText('工作区干净').query()).toBeNull()
  await btn('feature/b').click()
  await expect.poll(() => vi.mocked(GitOps.gitHistory).mock.calls.at(-1)?.[1]).toBe('refs/heads/feature/b')
  expect(btn('核对推送').query()).toBeNull()
  expect(GitOps.applyGit).not.toHaveBeenCalled()
})

for(const view of ['panel','summary']) for(const reason of ['moved','base']) {
  it('R5 '+view+' '+reason+' checks both Git objects before rendering and again before opening', async()=>{
    const open = vi.spyOn(Desk,'openLink').mockResolvedValue()
    const compare = vi.spyOn(GitOps,'comparison').mockResolvedValue({
      remote,base:'main',source:'feature/a',head,target:'review/a',
      refs:[{ref:'refs/heads/feature/a',oid:head},{ref:'refs/remotes/origin/review/a',oid:head}],
    })
    await setup('feature/a','review/a',false,view==='summary')
    const link=btn(/GitHub PR.*本机跟踪/)
    await expect.element(link,{timeout:1500}).toBeVisible()
    expect(compare.mock.calls.at(-1)?.[4]).toMatchObject({requirementId:3,branch:'feature/a',target:'review/a'})
    if (reason === 'moved') compare.mockRejectedValue(new Error('stale'))
    else compare.mockResolvedValue({...await compare.mock.results.at(-1)!.value,base:'release/v2'})
    await link.click()
    await expect.element(link,{timeout:1500}).not.toBeInTheDocument()
    expect(open).not.toHaveBeenCalled()
  })
}
