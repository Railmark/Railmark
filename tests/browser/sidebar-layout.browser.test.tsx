import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'
import { Sidebar } from '@/components/workspace/sidebar/sidebar'
import { ACCENT_KEY } from '@/lib/appearance-catalog'
import { saveAppearanceOption } from '@/lib/appearance-options'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollab } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'
import { useWorkspace } from '@/lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const versions = [
  makeVersion({ id: 1, name: '修复结算', health: 'off_track', sortOrder: 0 }),
  makeVersion({ id: 2, name: '支付与退款', pinned: true, sortOrder: 1 }),
  makeVersion({ id: 3, name: '订单修订', state: 'released' }),
]
const projects = [makeProject(1, 'payment-core'), makeProject(2, 'order-service')]
const links = [makeDelivery(1, 'payment-core'), makeDelivery(1, 'payment-core')]
const updatedAt = new Date().toISOString()
const requirements = [
  makeReq({ id: 1, versionId: 2, direction: '结算', title: '退款', assignee: '陈凡', assigneeActorId: 1, projects: links, updatedAt }),
  makeReq({ id: 2, versionId: 2, direction: '结算', title: '付款', state: 'done', updatedAt }),
  makeReq({ id: 3, versionId: 2, direction: '结算', title: '对账', parentId: 1, updatedAt }),
  makeReq({ id: 4, versionId: 1, direction: '交易', title: '查询', updatedAt: '2001-01-01T10:00:00Z' }),
  makeReq({ id: 5, versionId: 1, direction: '交易', title: '切换', state: 'canceled', updatedAt: '' }),
]
const callbacks = {
  onDashboard: vi.fn(), onMyWork: vi.fn(), onDirection: vi.fn(), onProjects: vi.fn(), onProject: vi.fn(),
  onTeamSection: vi.fn(), onNewDirection: vi.fn(), onVersion: vi.fn(), onNewVersion: vi.fn(), onEditVersion: vi.fn(), onSearch: vi.fn(),
}

beforeEach(async () => {
  vi.clearAllMocks()
  window.localStorage.clear()
  await page.viewport(1250, 800)
  useTeamStore.setState({
    activeTeamId: 1,
    teams: [{ id: 1, role: 'owner', name: '零售研发空间', issuePrefix: 'RM', source: 'local' }],
    actors: [
      { id: 1, displayName: '陈凡', teamId: 1, kind: 'human', enabled: true, userId: 'local-owner' },
      { id: 2, displayName: '周佳', teamId: 1, kind: 'human', enabled: true },
    ],
  })
  useCollab.setState({ key: scopeKey(), sessions: [] })
  useWorkspace.setState({
    data: {
      versions, projects, requirements, versionSortMode: 'custom', projectGrouping: false, lastVersionId: 1,
      planning: { revision: 1, lines: [], goals: [], handoffs: [], assignments: [{ id: 1, revision: 1, versionId: 2, actorId: 1, squadId: 0, role: '研发', startDate: '2026-01-01', endDate: '2026-12-31', percent: 60 }] },
    } as never,
    projectId: 2,
  })
})

function Navigation({ selectedProjectId = 1 }: { selectedProjectId?: number }) {
  return (
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view={selectedProjectId ? 'projects' : 'dashboard'} selectedProjectId={selectedProjectId} {...callbacks} />
      <SidebarTrigger aria-label="打开导航" />
    </SidebarProvider>
  )
}

test('快速切换主菜单时只有底色移动，项目树展开后仍与目标行对齐', async () => {
  const menu = (view: 'dashboard' | 'version' | 'projects' | 'my-work') => (
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view={view} {...callbacks} />
    </SidebarProvider>
  )
  const app = await render(menu('dashboard'))
  const nav = page.getByRole('navigation', { name: '工作区', exact: true }).element()
  const rows = ['版本工作台', '需求池', '本地项目', '团队与 AI', '协作空间'].map(name => button(name).element())
  expect(nav.contains(button('我的工作').element())).toBe(false)
  const positions = () => rows.map(row => row.getBoundingClientRect().top - nav.getBoundingClientRect().top)
  const original = positions()
  expect(original).toEqual([...original].sort((a, b) => a - b))
  await app.rerender(menu('projects'))
  await app.rerender(menu('dashboard'))
  await app.rerender(menu('version'))
  expect(positions()).toEqual(original)
  expect(rows[1].getAttribute('aria-current')).toBe('page')
  expect(rows[1].getAttribute('data-active')).toBe('true')
  await expect.poll(() => getComputedStyle(rows[1]).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  await app.rerender(menu('my-work'))
  expect(button('我的工作').element().getAttribute('aria-current')).toBe('page')
  expect(button('我的工作').element().getAttribute('data-active')).toBe('true')
  await app.rerender(menu('projects'))
  expect(positions()).toEqual(original)
  expect(rows[2].getAttribute('aria-current')).toBe('page')
})

test('协作空间在组织与 Bot 下方独立显示活跃会话数，点击直接打开', async () => {
  const onCollab = vi.fn()
  const row = { id: 'active', status: 'running' } as CollabSession
  useCollab.setState({ key: scopeKey(), sessions: [row] })
  const menu = (view: 'dashboard' | 'collab') => (
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view={view} {...callbacks} onCollab={onCollab} />
    </SidebarProvider>
  )
  const app = await render(menu('dashboard'))
  const group = button('团队与 AI')
  await expect.element(group).toHaveAttribute('aria-expanded', 'false')
  const collab = button('协作空间')
  await expect.element(collab.getByText('1')).toBeVisible()
  await collab.click()
  expect(onCollab).toHaveBeenCalledOnce()
  expect(callbacks.onTeamSection).not.toHaveBeenCalled()
  await app.rerender(menu('collab'))
  await expect.element(group).toHaveAttribute('aria-expanded', 'false')
  await expect.element(collab).toHaveAttribute('aria-current', 'page')
})

test('折叠的已发布版本在两条分隔线间居中，分组标题与操作共享高亮', async () => {
  await render(<Navigation />)
  const archived = button('已发布版本').element()
  const groupTop = (el: Element) => el.closest('[data-sidebar="group"]')!.getBoundingClientRect().top
  const rect = archived.getBoundingClientRect()
  const center = (groupTop(archived) + 1 + groupTop(button('业务线').element())) / 2
  expect(Math.abs(rect.top + rect.height / 2 - center)).toBeLessThanOrEqual(0.5)
  for (const [name, action] of [['进行中版本', '版本排序，自定义顺序'], ['业务线', '新建业务线']]) {
    const title = button(name)
    const header = title.element().closest('h2')!.parentElement!
    const background = () => getComputedStyle(header).backgroundColor
    const idle = background()
    await title.hover()
    await expect.poll(background).not.toBe(idle)
    expect(header.contains(button(action).element())).toBe(true)
    await button(action).hover()
    await expect.poll(background).not.toBe(idle)
    expect(title.element().getAttribute('aria-expanded')).toBe('true')
  }
})

test('深色侧栏折叠分组时，排序和新建始终与标题同排', async () => {
  const root = document.documentElement
  const palette = root.dataset.palette
  const dark = root.classList.contains('dark')
  root.classList.add('dark')
  root.dataset.palette = 'linear-dark'
  try {
    await render(<Navigation />)
    const title = button('进行中版本')
    for (const expanded of [false, true]) {
      await title.click()
      await expect.element(title).toHaveAttribute('aria-expanded', String(expanded))
      const label = title.element().getBoundingClientRect()
      for (const name of ['版本排序，自定义顺序', '新建版本']) {
        const action = button(name).element().getBoundingClientRect()
        expect(action.left).toBeGreaterThanOrEqual(label.right)
        expect(Math.abs(action.y + action.height / 2 - label.y - label.height / 2)).toBeLessThanOrEqual(0.5)
      }
    }
  } finally {
    root.classList.toggle('dark', dark)
    if (palette === undefined) delete root.dataset.palette
    else root.dataset.palette = palette
  }
})

test('原生窗口按钮占用空间时保留品牌字号和收起按钮，空间恢复后显示侧栏搜索', async () => {
  await render(<Navigation />)
  const header = document.querySelector<HTMLElement>('[data-slot=sidebar-header]')!
  const name = page.getByText('Railmark', { exact: true }).element()
  const size = getComputedStyle(name).fontSize
  const collapse = button('收起侧栏').element()
  const search = button('搜索工作区').element()
  const left = collapse.getBoundingClientRect().left
  header.style.setProperty('--mygo-titlebar-inset-left', '84px')
  expect(getComputedStyle(search).display).toBe('none')
  expect(getComputedStyle(name).fontSize).toBe(size)
  expect(getComputedStyle(name).position).not.toBe('absolute')
  expect(collapse.getBoundingClientRect().left).toBeCloseTo(left)
  expect(name.getBoundingClientRect().right).toBeLessThan(left)
  header.style.removeProperty('--mygo-titlebar-inset-left')
  await expect.element(button('搜索工作区')).toBeVisible()
})

test('置顶「我的工作」焦点舱区分进行中与待处理，本地项目为扁平导航入口且主色独立', async () => {
  saveAppearanceOption(ACCENT_KEY, 'cove')
  const app = await render(<Navigation selectedProjectId={0} />)
  const pod = button('我的工作')
  await expect.element(pod.getByText('待处理')).toBeVisible()
  await expect.element(pod.getByText('进行中')).toBeVisible()
  await expect.element(pod.getByText('60%')).toBeVisible()
  await expect.element(pod.getByText('陈凡 · 成员')).toBeVisible()
  await expect.element(button('打开项目 payment-core')).not.toBeInTheDocument()
  await expect.element(button('项目目录树')).not.toBeInTheDocument()

  await pod.click()
  expect(callbacks.onMyWork).toHaveBeenCalledOnce()

  const gateSession: CollabSession = {
    id: 'g-1', requirementId: 1, requirementKey: 'RM-1', name: '确认退款方案', workflowId: 1,
    stages: [{ title: '验收', actorId: 1, slot: 'acceptance' }], stageIndex: 0, status: 'blocked',
    gate: { id: 'gate-1', kind: 'acceptance', ownerActorId: 1, reason: '待确认' },
    messages: [], docs: [], comments: [], assets: [], updatedAt, revision: 1,
  }
  useCollab.setState({ key: scopeKey(), sessions: [gateSession] })
  await expect.element(pod.getByText('协作确认 1')).toBeVisible()
  expect(pod.element().getAttribute('data-urgent')).toBe('true')

  await app.rerender(<Navigation selectedProjectId={1} />)
  const projectsBtn = button('本地项目')
  await expect.element(projectsBtn).toHaveAttribute('aria-current', 'page')
  await expect.element(projectsBtn.getByText('2', { exact: true })).toBeVisible()
  await expect.element(button('项目目录树')).not.toBeInTheDocument()
  await expect.element(button('打开项目 payment-core')).not.toBeInTheDocument()
  await projectsBtn.click()
  expect(callbacks.onProjects).toHaveBeenCalledOnce()
  await button('搜索工作区').click()
  expect(callbacks.onSearch).toHaveBeenCalledOnce()
  await page.getByRole('button', { name: /^结算/ }).click()
  expect(callbacks.onDirection).toHaveBeenCalledWith('结算')
  await button('需求池').click()
  expect(callbacks.onVersion).toHaveBeenCalledWith(0)
  expect(window.localStorage.getItem(ACCENT_KEY)).toBe('cove')
})

test('侧栏收起时顶栏自动补位「我的工作」胶囊，展开时不重复渲染', async () => {
  const onMyWork = vi.fn()
  await render(
    <SidebarProvider className="relative flex h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view="dashboard" {...callbacks} onMyWork={onMyWork} />
      <div className="min-w-0 flex-1">
        <WorkspaceToolbar
          area="版本工作台" details={false} onHome={vi.fn()} onSearch={vi.fn()} loaded
          settingsOpen={false} onSettings={vi.fn()} onMyWork={onMyWork}
          myWorkSummary={{ active: false, pendingCount: 2, openCount: 1 }}
        />
      </div>
    </SidebarProvider>,
  )
  expect(document.querySelector('header button[aria-label="我的工作"]')).toBeNull()
  await button('收起侧栏').click()
  const pill = page.elementLocator(document.querySelector('header button[aria-label="我的工作"]')!)
  await expect.element(pill).toBeVisible()
  await expect.element(pill.getByText('2 待处理')).toBeVisible()
  await pill.click()
  expect(onMyWork).toHaveBeenCalledOnce()
  await button('展开侧栏').click()
  expect(document.querySelector('header button[aria-label="我的工作"]')).toBeNull()
})

test('手机侧栏可以滚动浏览长列表，进入版本自动关闭', async () => {
  await page.viewport(390, 640)
  const manyVersions = Array.from({ length: 35 }, (_, id) => makeVersion({ id: id + 10, name: '版本' + id, sortOrder: id }))
  await render(
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={manyVersions} requirements={requirements} versionId={0} view="dashboard" {...callbacks} />
      <SidebarTrigger aria-label="打开导航" />
    </SidebarProvider>,
  )
  await button('打开导航').click()
  const lastVersion = page.getByRole('option', { name: /版本34/ })
  await expect.element(lastVersion).toBeVisible()
  const content = document.querySelector<HTMLElement>('[data-slot=sidebar-content]')!
  expect(content.scrollHeight).toBeGreaterThan(content.clientHeight)
  expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth)
  await lastVersion.click()
  expect(callbacks.onVersion).toHaveBeenCalledWith(44)
  await expect.element(lastVersion).not.toBeInTheDocument()
})

test('支持自定义排序下的拖动，焦点停在版本行时可用键盘打开操作菜单', async () => {
  const extra = makeVersion({ id: 4, name: '站内通知', sortOrder: 3 })
  const reorder = vi.spyOn(useWorkspace.getState(), 'reorderVersions').mockResolvedValue(undefined)
  await render(<SidebarProvider className="relative h-dvh">
    <Sidebar versions={[...versions, extra]} requirements={requirements} versionId={0} view="dashboard" {...callbacks} />
  </SidebarProvider>)
  await button('新建版本').click()
  expect(callbacks.onNewVersion).toHaveBeenCalledOnce()
  await button('版本排序，自定义顺序').click()
  await expect.element(page.getByRole('menuitemradio', { name: /创建时间/ })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('menuitemradio', { name: /创建时间/ })).not.toBeInTheDocument()
  const source = page.getByRole('option', { name: /站内通知/ })
  const target = page.getByRole('option', { name: /修复结算/ })
  await userEvent.dragAndDrop(source, target, { sourcePosition: { x: 34, y: 12 }, targetPosition: { x: 32, y: 2 } })
  await expect.poll(() => reorder.mock.calls[0]?.[0].map(item => item.id)).toEqual([2, 4, 1, 3])
  target.element().focus()
  await userEvent.keyboard('{Shift>}{F10}{/Shift}')
  await expect.element(page.getByRole('menuitem', { name: '编辑版本' })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('menuitemradio', { name: /创建时间/ })).not.toBeInTheDocument()
  await expect.element(page.getByRole('menuitem', { name: '编辑版本' })).not.toBeInTheDocument()
  await button('已发布版本').click()
  await page.getByText('订单修订').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '编辑版本' }).click()
  await expect.poll(() => callbacks.onEditVersion.mock.calls).toEqual([[3]])
  await button('新建业务线').click()
  expect(callbacks.onNewDirection).toHaveBeenCalledOnce()
})
