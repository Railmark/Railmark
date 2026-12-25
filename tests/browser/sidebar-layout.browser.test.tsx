import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Sidebar } from '@/components/workspace/sidebar/sidebar'
import { ACCENT_KEY, LAYOUT_KEY } from '@/lib/appearance-catalog'
import { saveAppearanceOption } from '@/lib/appearance-options'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const tab = (name: string) => page.getByRole('tab', { name, exact: true })
const versions = [
  makeVersion({ id: 1, name: '修复结算', health: 'off_track', sortOrder: 0 }),
  makeVersion({ id: 2, name: '支付与退款', pinned: true, sortOrder: 1 }),
  makeVersion({ id: 3, name: '订单修订', state: 'released' }),
]
const projects = [makeProject(1, 'payment-core'), makeProject(2, 'order-service')]
const links = [makeDelivery(1, 'payment-core'), makeDelivery(1, 'payment-core')]
const updatedAt = new Date().toISOString()
const requirements = [
  makeReq({ id: 1, versionId: 2, direction: '结算', title: '退款', projects: links, updatedAt }),
  makeReq({ id: 2, versionId: 2, direction: '结算', title: '付款', state: 'done', updatedAt }),
  makeReq({ id: 3, versionId: 2, direction: '结算', title: '对账', parentId: 1, updatedAt }),
  makeReq({ id: 4, versionId: 1, direction: '交易', title: '查询', updatedAt: '2001-01-01T10:00:00Z' }),
  makeReq({ id: 5, versionId: 1, direction: '交易', title: '切换', state: 'canceled', updatedAt: '' }),
]
const callbacks = {
  onDashboard: vi.fn(), onDirection: vi.fn(), onProjects: vi.fn(), onProject: vi.fn(), onTeamSection: vi.fn(),
  onNewDirection: vi.fn(), onVersion: vi.fn(), onNewVersion: vi.fn(), onEditVersion: vi.fn(), onSearch: vi.fn(),
}

beforeEach(async () => {
  await page.viewport(1250, 800)
  useTeamStore.setState({
    activeTeamId: 1, teams: [{ id: 1, role: 'owner', name: '零售研发空间', issuePrefix: 'RM', source: 'local' }],
    actors: ['陈凡', '周佳', '李明'].map((displayName, id) => ({ id, displayName, teamId: 1, kind: 'human', enabled: true })),
  })
  useWorkspace.setState({ data: { versions, projects, requirements, versionSortMode: 'custom', projectGrouping: false, lastVersionId: 1 }, projectId: 2 })
})

function Navigation() {
  return (
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view="projects" selectedProjectId={1} {...callbacks} />
      <SidebarTrigger aria-label="打开导航" />
    </SidebarProvider>
  )
}

test('快速切换主菜单时只有底色移动，项目树展开后仍与目标行对齐', async () => {
  const menu = (view: 'dashboard' | 'version' | 'projects') => (
    <SidebarProvider className="relative h-dvh">
      <Sidebar versions={versions} requirements={requirements} versionId={0} view={view} {...callbacks} />
    </SidebarProvider>
  )
  const app = await render(menu('dashboard'))
  const nav = page.getByRole('navigation', { name: '工作区', exact: true }).element()
  const rows = ['版本工作台', '我的工作', '需求池', '本地项目'].map(name => button(name).element())
  const positions = () => rows.map(row => row.getBoundingClientRect().top - nav.getBoundingClientRect().top)
  const original = positions()
  await app.rerender(menu('projects'))
  await app.rerender(menu('dashboard'))
  await app.rerender(menu('version'))
  expect(positions()).toEqual(original)
  expect(rows[2].getAttribute('aria-current')).toBe('page')
  expect(rows[2].getAttribute('data-active')).toBe('true')
  await expect.poll(() => getComputedStyle(rows[2]).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  await app.rerender(menu('projects'))
  expect(positions()).toEqual(original)
  expect(rows[3].getAttribute('aria-current')).toBe('page')
  expect(rows[3].getAttribute('data-active')).toBe('true')
  expect(rows[2].getAttribute('aria-current')).toBeNull()
  await expect.poll(() => getComputedStyle(rows[3]).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  await expect.poll(() => getComputedStyle(rows[2]).backgroundColor).toBe('rgba(0, 0, 0, 0)')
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

test('切换侧栏即时生效，层级定位项目，热力图只统计近七天的主需求，主色独立', async () => {
  saveAppearanceOption(ACCENT_KEY, 'cove')
  await render(<Navigation />)
  await expect.element(page.getByText('2 个项目 · 3 位成员')).toBeVisible()
  await expect.element(button('打开项目 payment-core')).toHaveAttribute('aria-current', 'page')
  await button('项目目录树').click()
  await expect.element(button('打开项目 payment-core')).not.toBeInTheDocument()
  await button('项目目录树').click()
  await button('打开项目 order-service').click()
  expect(callbacks.onProject).toHaveBeenCalledWith(2)
  await button('本地项目').click()
  expect(callbacks.onProjects).toHaveBeenCalledOnce()
  await button('搜索工作区').click()
  expect(callbacks.onSearch).toHaveBeenCalledOnce()

  saveAppearanceOption(LAYOUT_KEY, 'pulse')
  await expect.element(page.getByRole('img', { name: /统计 2 条主需求的最后更新时间/ })).toBeVisible()
  await page.getByRole('button', { name: /^结算/ }).click()
  expect(callbacks.onDirection).toHaveBeenCalledWith('结算')
  await button('需求池').click()
  expect(callbacks.onVersion).toHaveBeenCalledWith(0)
  expect(window.localStorage.getItem(ACCENT_KEY)).toBe('cove')
})

test('进度按置顶版本的主需求计算，切换快捷入口后仍可新建、排序和编辑版本', async () => {
  saveAppearanceOption(LAYOUT_KEY, 'accord')
  await render(<Navigation />)
  await expect.element(page.getByText('50.0%')).toBeVisible()
  await button('置顶版本 支付与退款，2 条主需求已完成 1 条').click()
  expect(callbacks.onVersion).toHaveBeenCalledWith(2)
  await expect.element(button('打开项目 payment-core').getByText('1 项未完成')).toBeVisible()
  await button('打开项目 payment-core').click()
  expect(callbacks.onProject).toHaveBeenCalledWith(1)
  tab('常用项目').element().focus()
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(tab('版本')).toHaveAttribute('aria-selected', 'true')
  await button('新建版本').click()
  expect(callbacks.onNewVersion).toHaveBeenCalledOnce()
  await button('版本排序，自定义顺序').click()
  await expect.element(page.getByRole('menuitemradio', { name: /创建时间/ })).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await button('已发布版本').click()
  await page.getByText('订单修订').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '编辑版本' }).click()
  await expect.poll(() => callbacks.onEditVersion.mock.calls).toEqual([[3]])
  await tab('业务线').click()
  await button('新建业务线').click()
  expect(callbacks.onNewDirection).toHaveBeenCalledOnce()
})

test('手机侧栏可以滚动浏览长列表，进入项目自动关闭', async () => {
  await page.viewport(390, 640)
  const data = useWorkspace.getState().data!
  useWorkspace.setState({ data: { ...data, projects: Array.from({ length: 60 }, (_, id) => makeProject(id + 1, '工程' + id)) } })
  await render(<Navigation />)
  await button('打开导航').click()
  await expect.element(button('打开项目 工程59')).toBeVisible()
  const content = document.querySelector<HTMLElement>('[data-slot=sidebar-content]')!
  expect(content.scrollHeight).toBeGreaterThan(content.clientHeight)
  expect(content.scrollWidth).toBeLessThanOrEqual(content.clientWidth)
  await button('打开项目 工程59').click()
  expect(callbacks.onProject).toHaveBeenCalledWith(60)
  await expect.element(button('打开项目 工程59')).not.toBeInTheDocument()
})

test('支持自定义排序下的拖动，焦点停在版本行时可用键盘打开操作菜单', async () => {
  const extra = makeVersion({ id: 4, name: '站内通知', sortOrder: 3 })
  const reorder = vi.spyOn(useWorkspace.getState(), 'reorderVersions').mockResolvedValue(undefined)
  await render(<SidebarProvider className="relative h-dvh">
    <Sidebar versions={[...versions, extra]} requirements={requirements} versionId={0} view="dashboard" {...callbacks} />
  </SidebarProvider>)
  const source = page.getByRole('option', { name: /站内通知/ })
  const target = page.getByRole('option', { name: /修复结算/ })
  // React Aria treats an exact center press as a virtual screen-reader drag.
  await userEvent.dragAndDrop(source, target, { sourcePosition: { x: 34, y: 12 }, targetPosition: { x: 32, y: 2 } })
  await expect.poll(() => reorder.mock.calls[0]?.[0].map(item => item.id)).toEqual([2, 4, 1, 3])
  target.element().focus()
  await userEvent.keyboard('{Shift>}{F10}{/Shift}')
  await expect.element(page.getByRole('menuitem', { name: '编辑版本' })).toBeVisible()
  await userEvent.keyboard('{Escape}')
})
