import { beforeEach, expect, test } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '../../components/workspace/shell/workspace-app'
import { useWorkspace } from '../../lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const heading = (name: string) => page.getByRole('heading', { name, exact: true })

beforeEach(async () => {
  await page.viewport(1440, 900)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  localStorage.setItem('railmark.web_workspace.v1:web:1', JSON.stringify({
    projects: [makeProject(1, 'order-service'), makeProject(2, 'merchant-web')],
    versions: [makeVersion({ id: 10, name: '支付与退款' }), makeVersion({ id: 11, name: '订单修复' })],
    requirements: [10, 11].map(id => makeReq({ id, versionId: id, title: '核对订单' + id,
      projects: [makeDelivery(1, 'order-service')] })),
    lastVersionId: 10,
  }))
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.poll(() => useWorkspace.getState().data?.projects.length).toBe(2)
  await button('本地项目').click()
  await expect.element(heading('order-service')).toBeVisible()
})

test('从矩阵进入选中的版本看板，返回时保留搜索、单元格和焦点', async () => {
  const search = page.getByRole('textbox', { name: '搜索项目' })
  await search.fill('order')
  await page.getByRole('tab', { name: '版本矩阵' }).click()
  const cell = button(/order-service · 订单修复/)
  await cell.click()
  await button('查看版本看板').click()
  await expect.element(heading('订单修复')).toBeVisible()
  await expect.element(page.getByRole('tab', { name: '看板视图' })).toHaveAttribute('aria-selected', 'true')
  await button('返回版本矩阵').click()
  await expect.element(cell).toHaveAttribute('aria-pressed', 'true')
  await expect.element(search).toHaveValue('order')
  await expect.element(button('查看版本看板')).toHaveFocus()
  await page.viewport(390, 844)
  const frame = page.getByRole('table').element().parentElement!
  await expect.poll(() => cell.element().getBoundingClientRect().right <= frame.getBoundingClientRect().right).toBe(true)
  expect(cell.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(
    button('查看项目 order-service').element().getBoundingClientRect().right - 1)
})

test('补齐校验命令后保留当前项目，清除筛选后仍能核对保存结果', async () => {
  await button(/按项目状态筛选/).click()
  await page.getByRole('option', { name: /待配置校验/ }).click()
  await button('项目设置').click()
  await page.getByRole('textbox', { name: /默认校验命令/ }).fill('npm test')
  await button('保存设置').click()
  await expect.element(page.getByText(/order-service 已保存/)).toBeVisible()
  await expect.element(heading('order-service')).toBeVisible()
  await expect.element(page.getByRole('option', { name: /order-service/ })).not.toBeInTheDocument()
  await expect.element(page.getByRole('option', { name: /merchant-web/ })).toBeVisible()
  await button('清除筛选').click()
  await expect.element(page.getByText('npm test')).toBeVisible()
  await expect.element(heading('order-service')).toBeVisible()
  await expect.element(button('清除筛选')).not.toBeInTheDocument()
})

test('设置中搜索项目和需求直接进入结果，Esc 只关闭最上层', async () => {
  const settings = page.getByRole('link', { name: /工作区设置/ })
  const search = async (query: string) => {
    await settings.click()
    await expect.element(button('返回工作区')).toBeVisible()
    await button(/搜索或命令/).click()
    await page.getByPlaceholder('输入 RM-编号、需求、项目或命令').fill(query)
  }
  await search('merchant-web')
  await page.getByRole('dialog').getByRole('option', { name: 'merchant-web' }).click()
  await expect.element(heading('merchant-web')).toBeVisible()
  await search('核对订单11')
  await page.getByRole('dialog').getByRole('option', { name: /核对订单11/ }).click()
  await expect.element(button(/返回项目/)).toBeVisible()
  await button(/返回项目/).click()
  await search('order')
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  await expect.element(button('返回工作区')).toBeVisible()
  await userEvent.keyboard('{Escape}')
  await expect.element(heading('merchant-web')).toBeVisible()
})
