import { beforeEach, expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { emptyVersionFilters, useVersionLists } from '@/components/workspace/version/version-list-state'
import { useWorkspace } from '@/lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string) => page.getByRole('button', { name, exact: true })
const queue = page.getByRole('navigation', { name: '需求队列' })
const navigation = page.getByRole('navigation', { name: '切换需求' })
const state = () => useWorkspace.getState()
const source = (name: string) => page.getByRole('button', { name: new RegExp('返回.*' + name) })

beforeEach(async () => {
  await page.viewport(1440, 900)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  useVersionLists.setState(useVersionLists.getInitialState(), true)
  const projects = [makeDelivery(1, 'merchant-web')]
  const requirements = [
    makeReq({ id: 1, versionId: 10, title: '结算核对', state: 'in_progress', plannedDate: '2026-12-10', projects }),
    makeReq({ id: 2, versionId: 10, title: '结算补录', state: 'todo', plannedDate: '2026-12-18', projects }),
    makeReq({ id: 3, versionId: 10, title: '账单导出', state: 'todo', projects }),
    makeReq({ id: 4, versionId: 10, title: '补充子任务', parentId: 2 }),
    makeReq({ id: 5, versionId: 11, title: '结算复盘', state: 'todo' }),
  ]
  localStorage.setItem('railmark.web_workspace.v1:web:1', JSON.stringify({
    projects: [makeProject(1, 'merchant-web')],
    versions: [makeVersion({ id: 10, name: '支付与退款' }), makeVersion({ id: 11, name: '订单修复' })],
    requirements,
  }))
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.poll(() => state().data?.requirements.length).toBe(5)
})

test('项目引用只打开单条需求，返回项目时保留关联需求列表', async () => {
  await button('本地项目').click()
  await page.getByText('结算补录', { exact: true }).click()
  await expect.poll(() => state().view).toBe('requirement')
  await expect.element(queue).not.toBeInTheDocument()
  await expect.element(navigation).not.toBeInTheDocument()
  const git = page.getByRole('button', { name: /核对 merchant-web 的 Git 状态/ })
  await expect.element(git).toBeVisible()
  const row = git.element().closest('[role=group]')!
  const gap = () => row.getBoundingClientRect().right - git.element().querySelector('span')!.getBoundingClientRect().right
  expect(gap()).toBeCloseTo(9, 0)
  await page.viewport(320, 844)
  await expect.poll(() => row.scrollWidth <= row.clientWidth).toBe(true)
  await page.viewport(1440, 900)
  await source('项目').click()
  await expect.element(page.getByText('结算补录', { exact: true })).toBeVisible()
})

test('版本队列沿用筛选和分组顺序，子任务返回后恢复队列，翻页后直接返回版本', async () => {
  useVersionLists.getState().setFilters(10, { ...emptyVersionFilters, query: '结算' })
  state().openVersion(10)
  await button('结算补录').click()
  await expect.element(queue).toBeVisible()
  await expect.element(queue.getByText('账单导出')).not.toBeInTheDocument()
  await expect.element(queue.getByText('结算复盘')).not.toBeInTheDocument()
  await expect.element(button('上一条需求')).toBeDisabled()
  await button('补充子任务').click()
  await expect.element(queue).not.toBeInTheDocument()
  await expect.element(navigation).not.toBeInTheDocument()
  await button('返回原需求').click()
  await expect.element(queue).toBeVisible()
  await button('下一条需求').click()
  await expect.poll(() => state().requirementId).toBe(1)
  await source('支付与退款').click()
  await expect.element(button('结算补录')).toBeVisible()
  await expect.element(button('账单导出')).not.toBeInTheDocument()
})

test.each(['board', 'calendar'] as const)('保留 %s 的筛选及来源顺序', async viewMode => {
  useVersionLists.getState().setFilters(10, { ...emptyVersionFilters, viewMode, query: '结算' })
  state().openVersion(10)
  await page.getByText('结算补录', { exact: true }).click()
  await expect.element(queue.getByText('结算核对')).toBeVisible()
  await expect.element(queue.getByText('账单导出')).not.toBeInTheDocument()
  await button(viewMode === 'board' ? '下一条需求' : '上一条需求').click()
  await expect.poll(() => state().requirementId).toBe(1)
  await source('支付与退款').click()
  await expect.element(page.getByText('结算补录', { exact: true })).toBeVisible()
  await expect.element(page.getByText('账单导出', { exact: true })).not.toBeInTheDocument()
})

test('业务线队列跨版本浏览，返回后保留原筛选', async () => {
  state().openDirection('up')
  await page.getByRole('textbox', { name: '搜索业务线需求' }).fill('结算')
  await button('结算复盘').click()
  await expect.element(queue.getByText('结算补录')).toBeVisible()
  await expect.element(queue.getByText('账单导出')).not.toBeInTheDocument()
  await queue.getByText('结算补录').click()
  await expect.poll(() => state().requirementId).toBe(2)
  await source('up').click()
  await expect.element(button('结算复盘')).toBeVisible()
  await expect.element(button('账单导出')).not.toBeInTheDocument()
})

test('命令面板跳转前确认正文草稿，继续编辑保留原队列，放弃后进入目标版本', async () => {
  state().openVersion(10)
  await button('结算补录').click()
  await button('编辑需求内容').click()
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(editor).toHaveFocus()
  await userEvent.keyboard('草稿内容')
  await userEvent.keyboard('{Control>}k{/Control}')
  await page.getByPlaceholder(/输入 RM-编号/).fill('前往需求池')
  await userEvent.keyboard('{Enter}')
  await button('继续编辑').click()
  await expect.element(editor.getByText('草稿内容', { exact: true })).toBeVisible()
  await expect.element(queue).toBeVisible()

  await page.getByRole('button', { name: /搜索或命令/ }).click()
  await page.getByPlaceholder(/输入 RM-编号/).fill('订单修复')
  await page.getByRole('dialog').getByRole('option', { name: '订单修复' }).click()
  await button('放弃修改').click()
  await expect.poll(() => [state().view, state().versionId]).toEqual(['version', 11])
  await expect.element(editor).not.toBeInTheDocument()
})
