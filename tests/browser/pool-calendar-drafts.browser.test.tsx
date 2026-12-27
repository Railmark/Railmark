import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { poolFilters, useVersionLists } from '@/components/workspace/version/version-list-state'
import { makeReq, makeVersion } from './dashboard-fixture'

test('跨日快建先确认原稿日期，另建后仍可切回原稿，顶栏按当天新建', async ({ onTestFinished }) => {
  const original = useVersionLists.getState()
  onTestFinished(() => { useVersionLists.setState(original); sessionStorage.clear() })
  useVersionLists.setState({ filters: {} })
  sessionStorage.clear()
  await page.viewport(1440, 920)
  await render(<div className="h-dvh"><RequirementPool data={{
    versions: [makeVersion({ id: 1, name: '退款', startDate: '2026-12-01' })],
    projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'manual',
    requirements: [makeReq({ id: 1, title: '退款', versionId: 0 })],
  }} onOpen={vi.fn()} /></div>)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const add = (day: number) => button('为 2026-12-' + day + ' 新建需求')
  const planned = (day: number) => button('计划日期：2026-12-' + day)
  const title = page.getByRole('textbox', { name: '需求标题' })
  await page.getByRole('tab', { name: '日历' }).click()
  await add(29).click()
  await expect.element(planned(29)).toBeVisible()
  await title.fill('门店退款进度导出')
  await button('收起草稿').click()
  await add(31).click()
  await expect.element(button('创建需求')).toBeDisabled()
  await button('保留 2026/12/29').click()
  await expect.element(planned(29)).toBeVisible()
  await button('收起草稿').click()
  await button('查看 2026-12-31 日程').first().click()
  await button('新建需求').click()
  await button('保留原稿，另建需求').click()
  await expect.element(planned(31)).toBeVisible()
  await expect.element(title).toHaveValue('')
  await title.fill('月末核对')
  await page.getByRole('button', { name: /切换草稿/ }).click()
  await page.getByRole('option', { name: /门店退款进度导出/ }).click()
  await expect.element(title).toHaveValue('门店退款进度导出')
  await expect.element(planned(29)).toBeVisible()
  await button('收起草稿').click()
  await add(31).click()
  await button('改为 2026/12/31').click()
  await expect.element(planned(31)).toBeVisible()
  await expect.element(title).toHaveValue('门店退款进度导出')
})

test('会话存储满时另建不覆盖原稿，新旧稿各自保留版本和业务线', async ({ onTestFinished }) => {
  const original = useVersionLists.getState()
  const lines = ['支付', '物流'].map((name, i) => ({
    id: i + 1, name, description: '', tone: 'blue' as const, ownerId: 0, archivedAt: '',
  }))
  const scope = (id: number) => ({ ...poolFilters, targetVersionId: id, direction: 'line:' + id, viewMode: 'board' as const })
  useVersionLists.setState({ filters: { 0: scope(1) } })
  sessionStorage.clear()
  await page.viewport(1440, 920)
  const originalSet = Storage.prototype.setItem
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (this === sessionStorage && key.startsWith('railmark:backlog:')) throw new DOMException('quota', 'QuotaExceededError')
    originalSet.call(this, key, value)
  })
  onTestFinished(() => { write.mockRestore(); useVersionLists.setState(original); sessionStorage.clear() })
  await render(<div className="h-dvh"><RequirementPool data={{
    versions: lines.map(line => makeVersion({ id: line.id, name: 'v' + line.id })),
    projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'manual',
    requirements: lines.map(line => makeReq({ id: line.id, title: line.name, versionId: line.id, businessLineId: line.id, direction: line.name })),
    planning: { lines, assignments: [], goals: [], handoffs: [], revision: 1 },
  }} onOpen={vi.fn()} /></div>)
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const title = page.getByRole('textbox', { name: '需求标题' })
  await button('在开发中快速添加需求').click()
  await title.fill('旧稿')
  await expect.element(page.getByText('仅保留到刷新前')).toBeVisible()
  await button('收起草稿').click()
  useVersionLists.getState().setFilters(0, scope(2))
  await expect.element(button(/按版本筛选/)).toHaveTextContent('v2')
  await button('在待开始快速添加需求').click()
  await button('保留原稿，另建需求').click()
  await expect.element(button(/^选择 v2/)).toHaveAttribute('aria-pressed', 'true')
  await expect.element(button(/物流 业务线/)).toBeVisible()
  await title.fill('新稿')
  await button('收起草稿').click()
  await button('新建需求').click()
  await expect.element(title).toHaveValue('')
  await button(/切换草稿/).click()
  write.mockRestore()
  await page.getByRole('option', { name: /旧稿/ }).click()
  await expect.element(title).toHaveValue('旧稿')
  await expect.element(button(/^选择 v1/)).toHaveAttribute('aria-pressed', 'true')
  await expect.element(button(/支付 业务线/)).toBeVisible()
})
