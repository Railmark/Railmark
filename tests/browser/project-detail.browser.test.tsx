import { beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectDetail } from '../../components/workspace/project/project-detail'
import { useTeamStore } from '../../lib/cloud/team-store'
import { resetChecks } from '../../lib/git-checks'
import { Desk } from '../../lib/mygo'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { useWorkspace } from '../../lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/cloud/runtime')>(),
  isDesktopRuntime: () => true,
  copyToClipboard: (value: string) => Desk.copyText(value),
}))

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const remote = 'git@example.org:platform/service.git'
const project = makeProject(1, 'service')
project.defaultGroup = 'backend'
project.verifyCommand = 'go test ./...'
project.directories[0].remote = remote
project.directories.push({ id: 11, projectId: project.id, path: '/repo/service-dev', remote })
const delivery = makeDelivery(project.id, project.name)
const versions = [
  makeVersion({ id: 4, name: 'v1.1', health: 'off_track' }),
  makeVersion({ id: 3, name: 'v1.0', state: 'released' }),
]
const requirements = [
  makeReq({ id: 1, versionId: 4, title: '检查记录', assignee: '小周', state: 'in_review', projects: [
    delivery, { ...delivery, group: 'backend', branch: 'feat/backend' }, { ...delivery, projectId: 2, branch: 'other' },
  ] }),
  makeReq({ id: 2, versionId: 4, title: '已有功能', state: 'done', projects: [delivery] }),
  makeReq({ id: 3, versionId: 3, title: '旧版', state: 'canceled', projects: [delivery] }),
  makeReq({ id: 4, versionId: 0, title: '下轮跟进', projects: [{ ...delivery, branch: '' }] }),
  makeReq({ id: 5, versionId: 4, parentId: 1, title: '检查子项', projects: [delivery] }),
  makeReq({ id: 6, versionId: 4, title: '不关联' }),
]
const props = {
  project, requirements, versions, onBack: vi.fn(), backLabel: '项目库', onRename: vi.fn(), onAddDirectory: vi.fn(),
  onRequirement: vi.fn(), onGit: vi.fn(), importing: false,
}

beforeEach(() => {
  useTeamStore.setState({ initialized: true, teams: [], activeTeamId: 1 })
  resetChecks()
  vi.spyOn(GitOps, 'inspectGit').mockImplementation(async (_, __, directoryId) => ({
    directoryId, branch: directoryId === 10 ? 'release' : 'dev', issue: '',
  } as GitSnapshot))
})

it('按目录独立读取当前分支，保留查看 Git、设置、添加、复制与移除确认', async () => {
  const copy = vi.spyOn(Desk, 'copyText').mockResolvedValue()
  await page.viewport(838, 900)
  await render(<ProjectDetail {...props} />)
  await expect.element(page.getByText('release', { exact: true })).toBeVisible()
  await expect.element(page.getByText('dev', { exact: true })).toBeVisible()
  expect(GitOps.inspectGit).toHaveBeenCalledWith(expect.any(String), 1, 11, '/repo/service-dev')
  await button('查看 Git').nth(1).click()
  expect(props.onGit).toHaveBeenCalledWith({ directoryId: 11, path: '/repo/service-dev', projectId: 1, name: 'service' })
  await button('项目设置').click()
  expect(props.onRename).toHaveBeenCalledOnce()
  await button('添加目录').click()
  expect(props.onAddDirectory).toHaveBeenCalledOnce()
  await button('复制仓库地址').click()
  expect(copy).toHaveBeenCalledWith(remote)
  await expect.element(page.getByText('已复制')).toBeVisible()
  await button('更多项目操作').click()
  await page.getByRole('menuitem', { name: /移除目录.*service-dev/ }).click()
  await expect.element(page.getByRole('alertdialog')).toBeVisible()
  await page.getByText('取消', { exact: true }).click()
  await expect.element(button('更多项目操作')).toHaveFocus()
  await button('更多项目操作').click()
  await page.getByRole('menuitem', { name: '移除项目' }).click()
  await expect.element(page.getByRole('alertdialog').getByText('移除项目「service」？')).toBeVisible()
  await page.getByText('取消', { exact: true }).click()
})

it('项目仍在使用时列出关联需求，不提供移除确认', async () => {
  const previous = useWorkspace.getState().data
  useWorkspace.setState({ data: {
    projects: [project], requirements, versions, lastVersionId: 4, projectGrouping: false, versionSortMode: 'custom',
  } })
  try {
    await render(<ProjectDetail {...props} />)
    await button('更多项目操作').click()
    await page.getByRole('menuitem', { name: '移除项目' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText('项目仍在使用，不能移除')).toBeVisible()
    await expect.element(dialog.getByText('检查记录')).toBeVisible()
    await expect.element(dialog.getByRole('button', { name: '移除项目' })).not.toBeInTheDocument()
    await button('知道了').click()
  } finally {
    useWorkspace.setState({ data: previous })
  }
})

it('同一需求的多分支只计一次，主需求进度保持固定，待排期和直接关联子项可打开', async () => {
  await page.viewport(838, 900)
  await render(<ProjectDetail {...props} />)
  await expect.element(button('未完成 3')).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByRole('heading', { name: /关联需求.*5.*1 条子需求/ })).toBeVisible()
  const version = button(/v1.1.*延期.*主需求已完成.*1 \/ 2/)
  await expect.element(version).toHaveAttribute('aria-expanded', 'true')
  await expect.element(button(/检查记录.*feat\/ui.*feat\/backend.*小周.*待评审/)).toBeVisible()
  await expect.element(button(/other|不关联|已有功能|旧版/)).not.toBeInTheDocument()
  await version.click()
  await expect.element(version).toHaveAttribute('aria-expanded', 'false')
  expect(document.getElementById('project-version-4')?.hasAttribute('inert')).toBe(true)
  await button('全部').click()
  await expect.element(button(/v1.0.*已发布/)).toBeVisible()
  await expect.element(button(/旧版.*已取消/)).toBeVisible()
  await version.click()
  await expect.element(button(/已有功能/)).toBeVisible()
  await button('未完成 3').click()
  await button(/子需求.*检查子项/).click()
  expect(props.onRequirement).toHaveBeenCalledWith(requirements[4])
  await expect.element(button(/待排期/)).toBeVisible()
  const unscheduled = button(/下轮跟进.*待绑定分支/)
  unscheduled.element().focus()
  await userEvent.keyboard('{Enter}')
  expect(props.onRequirement).toHaveBeenLastCalledWith(requirements[3])
})

it('窄容器容纳长路径、命令、分支和需求标题，读取异常不替换为需求分支', async () => {
  const long = 'change-'.repeat(15)
  vi.mocked(GitOps.inspectGit).mockRejectedValueOnce(new Error('找不到目录'))
  const item = makeReq({ id: 7, title: long, versionId: 0, projects: [{ ...delivery, branch: long }] })
  const directory = { ...project.directories[0], path: '/repo/' + long }
  const narrow = { ...project, directories: [directory], name: long, verifyCommand: long }
  await page.viewport(390, 844)
  await render(<div style={{ width: 288 }}><ProjectDetail {...props} project={narrow} requirements={[item]} /></div>)
  await expect.element(page.getByText(/读取失败.*找不到目录/)).toBeVisible()
  const detail = page.getByRole('article').element()
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth)
  await button(/RM-7/).click()
  expect(props.onRequirement).toHaveBeenCalledWith(item)
})
