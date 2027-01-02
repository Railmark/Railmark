import { beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectDetail } from '@/components/workspace/project/project-detail'
import { useTeamStore } from '@/lib/cloud/team-store'
import { resetChecks } from '@/lib/git-checks'
import { Desk } from '@/lib/mygo'
import { GitOps, type GitSnapshot } from '@/lib/mygo-git'
import { useWorkspace } from '@/lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('@/lib/cloud/runtime', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/cloud/runtime')>(),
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
  const open = vi.spyOn(Desk, 'openDirectory').mockRejectedValueOnce(new Error('目录不存在')).mockResolvedValue()
  await page.viewport(838, 900)
  await render(<ProjectDetail {...props} />)
  await expect.element(page.getByText('release', { exact: true })).toBeVisible()
  await expect.element(page.getByText('dev', { exact: true })).toBeVisible()
  expect(GitOps.inspectGit).toHaveBeenCalledWith(expect.any(String), 1, 11, '/repo/service-dev')
  await button('打开所在文件夹').nth(1).click()
  expect(open).toHaveBeenCalledWith(11)
  await expect.element(page.getByText(/无法打开目录.*目录不存在/)).toBeVisible()
  await button('打开所在文件夹').nth(1).click()
  await expect.element(page.getByText(/无法打开目录/)).not.toBeInTheDocument()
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

it('单目录直接进入移除确认，取消后焦点回到移除按钮', async () => {
  await render(<ProjectDetail {...props} project={{ ...project, directories: project.directories.slice(0, 1) }} />)
  await expect.element(button('更多项目操作')).not.toBeInTheDocument()
  await button('移除项目').click()
  await expect.element(page.getByRole('alertdialog').getByText('移除项目「service」？')).toBeVisible()
  await page.getByRole('alertdialog').getByText('取消', { exact: true }).click()
  await expect.element(button('移除项目')).toHaveFocus()
})

it('不向未绑定本机目录的项目提供文件夹入口', async () => {
  const unbound = { ...project, directories: [{ ...project.directories[0], id: 0, path: remote }] }
  await render(<ProjectDetail {...props} project={unbound} />)
  await expect.element(button('打开所在文件夹')).not.toBeInTheDocument()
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

it('工作台 292px 目录卡固定单行展示可读路径（零折叠零高度跳动），悬浮提示完整路径，复制使用原始路径且交付约定逐行对齐', async () => {
  vi.stubGlobal('mygo', { platform: 'darwin' })
  const copy = vi.spyOn(Desk, 'copyText').mockResolvedValueOnce().mockRejectedValueOnce(new Error('denied'))
  const path = '/Users/demo/Library/Application Support/Railmark-Mock-W1tYQM/merchant-web'
  const item = makeProject(1, 'merchant-web')
  item.branchPrefix = 'feature/'
  item.directories[0].path = path
  vi.mocked(GitOps.inspectGit).mockResolvedValue({ directoryId: 10, branch: 'main', issue: '' } as GitSnapshot)
  try {
    await page.viewport(1100, 840)
    await render(<ProjectDetail {...props} project={item} />)
    const inspector = page.getByRole('complementary', { name: '项目信息' })
    const [finder, git, copyBtn] = [button('在访达中打开'), button('查看 Git'), button('复制路径')]
    const shortPath = inspector.getByText('~/Library/…/merchant-web')
    await expect.element(button(/展开完整路径|收起完整路径/)).not.toBeInTheDocument()
    await expect.element(shortPath).toBeVisible()
    await expect.element(finder).toBeVisible()
    await expect.element(inspector.getByText('main', { exact: true }).first()).toBeVisible()
    await document.fonts.ready
    const card = inspector.element()
    const initialHeight = card.clientHeight
    expect([card.clientWidth, card.scrollWidth]).toEqual([292, 292])
    expect(initialHeight).toBeLessThan(310)
    const branch = inspector.getByText('main', { exact: true }).first().element()
    const titleEl = inspector.getByText('merchant-web', { exact: true }).element()
    const icon = (el: Element) => el.querySelector('svg')!
    const center = (el: Element) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 }
    const checkAlignment = () => {
      const repo = icon(titleEl.parentElement!)
      const checkout = icon(branch.parentElement!)
      expect(repo.getBoundingClientRect().left).toBeCloseTo(checkout.getBoundingClientRect().left, 0)
      expect(center(repo)).toBeCloseTo(center(icon(copyBtn.element())), 0)
      const row = [checkout, icon(finder.element()), icon(git.element()), finder.getByText('在访达中打开').element(),
        git.getByText('查看 Git').element(), branch].map(center)
      expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(0.5)
    }
    checkAlignment()
    const values = Array.from(card.querySelectorAll('dd'))
    expect(values).toHaveLength(4)
    for (const value of values) {
      const rect = value.getBoundingClientRect()
      expect(rect.right).toBeCloseTo(values[0].getBoundingClientRect().right, 0)
      expect(Math.abs(rect.top - value.previousElementSibling!.getBoundingClientRect().top)).toBeLessThan(4)
    }
    await inspector.screenshot({ path: '../../.vitest/review/studio-directory.png' })
    await finder.hover()
    checkAlignment()
    await git.hover()
    checkAlignment()
    await shortPath.hover()
    await expect.element(page.getByRole('tooltip')).toHaveTextContent(path)
    expect(card.clientHeight).toBe(initialHeight)
    await inspector.screenshot({ path: '../../.vitest/review/studio-directory-hover.png' })
    await copyBtn.click()
    expect(copy).toHaveBeenCalledWith(path)
    expect(card.clientHeight).toBe(initialHeight)
    await copyBtn.click()
    await expect.element(inspector.getByText('复制失败')).toBeVisible()
    await expect.element(inspector.getByText(path)).toBeVisible()
    expect(card.clientHeight).toBe(initialHeight)
    document.documentElement.classList.add('dark')
    await inspector.screenshot({ path: '../../.vitest/review/studio-directory-fallback.png' })
  } finally {
    document.documentElement.classList.remove('dark')
    vi.unstubAllGlobals()
  }
})

it('长分支独占一行，查看 Git 与文件夹操作保持同行', async () => {
  const branch = 'feature/refund-confirmation'
  vi.mocked(GitOps.inspectGit).mockResolvedValue({ directoryId: 10, branch, issue: '' } as GitSnapshot)
  await page.viewport(1110, 800)
  await render(<ProjectDetail {...props} project={makeProject(1, 'merchant-web')} />)
  const label = page.getByText(branch, { exact: true })
  await expect.element(label).toBeVisible()
  expect(label.element().scrollWidth).toBeLessThanOrEqual(label.element().clientWidth)
  const git = button('查看 Git').element().getBoundingClientRect()
  expect(label.element().getBoundingClientRect().bottom).toBeLessThan(git.top)
  expect(button('打开所在文件夹').element().getBoundingClientRect().top).toBeCloseTo(git.top, 0)
  await page.getByRole('complementary', { name: '项目信息' }).screenshot({ path: '../../.vitest/review/studio-directory-branch.png' })
})

it('嵌套子需求紧贴父需求按树形缩进排列，右侧列与父行严格对齐', async () => {
  await page.viewport(1100, 840)
  await render(<ProjectDetail {...props} />)
  await button('全部').click()
  const rows = Array.from(document.querySelectorAll('#project-version-4 button[id^="project-requirement-"]'))
  expect(rows.map(el => el.id)).toEqual(['project-requirement-1', 'project-requirement-5', 'project-requirement-2'])
  const [parentEl, childEl] = rows
  expect(childEl.closest('[role="group"]')).not.toBeNull()
  const parentKey = parentEl.querySelector('span > span')!.getBoundingClientRect()
  const childKey = childEl.querySelector('span > span')!.getBoundingClientRect()
  expect(childKey.left - parentKey.left).toBeGreaterThanOrEqual(18)
  for (const idx of [1, 2, 3]) {
    expect(childEl.children[idx].getBoundingClientRect().left).toBeCloseTo(parentEl.children[idx].getBoundingClientRect().left, 0)
  }
  await page.getByRole('article').screenshot({ path: '../../.vitest/review/project-req-tree-desktop.png' })
})

it('父需求被过滤或未关联本项目时，孤立子需求显示父级键引用且 390px 无水平溢出', async () => {
  const orphanFromDone = makeReq({ id: 8, versionId: 4, parentId: 2, title: '已完结父项的跟进子需求，窄屏自动折行且保持清晰层级', projects: [delivery] })
  const orphanCross = makeReq({ id: 9, versionId: 4, parentId: 6, title: '跨项目父需求下的独立子项', projects: [delivery] })
  await page.viewport(390, 844)
  await render(<ProjectDetail {...props} requirements={[...requirements, orphanFromDone, orphanCross]} />)
  await expect.element(page.getByText('↳ RM-2', { exact: true })).toBeVisible()
  await expect.element(page.getByText('↳ RM-6', { exact: true })).toBeVisible()
  const detail = page.getByRole('article').element()
  expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth)
  await page.getByRole('region', { name: /关联需求/ }).screenshot({ path: '../../.vitest/review/project-req-tree-mobile.png' })
  await button(/子需求.*已完结父项/).click()
  expect(props.onRequirement).toHaveBeenCalledWith(orphanFromDone)
})

it('交付约定支持原地编辑、枚举分组切换与未设置校验命令直达聚焦', async () => {
  const { WorkspaceAdapter } = await import('@/lib/workspace-adapter')
  const saveSpy = vi.spyOn(WorkspaceAdapter, 'saveProjectSettings').mockResolvedValue()
  const reloadSpy = vi.spyOn(useWorkspace.getState(), 'reload').mockResolvedValue()
  const onSaved = vi.fn()
  await page.viewport(1100, 840)
  await render(<ProjectDetail {...props} project={{ ...project, defaultGroup: 'frontend', verifyCommand: '' }} onSaved={onSaved} />)
  await button('未设置 · 去配置').click()
  const input = page.getByRole('textbox', { name: '校验命令' })
  await expect.element(input).toBeVisible()
  await expect.element(input).toHaveFocus()
  const groupControl = page.getByRole('group', { name: '默认分组' })
  await expect.element(groupControl.getByRole('button', { name: '前端' })).toHaveAttribute('aria-pressed', 'true')
  await groupControl.getByRole('button', { name: '后端' }).click()
  await expect.element(groupControl.getByRole('button', { name: '后端' })).toHaveAttribute('aria-pressed', 'true')
  await input.fill('npm run typecheck')
  await button('保存').click()
  await expect.poll(() => saveSpy.mock.calls.length).toBe(1)
  expect(saveSpy).toHaveBeenCalledWith(project.id, expect.objectContaining({ defaultGroup: 'backend', verifyCommand: 'npm run typecheck' }))
  expect(reloadSpy).toHaveBeenCalledOnce()
  expect(onSaved).toHaveBeenCalledWith(project.id)
})
