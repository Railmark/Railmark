import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { useVersionLists } from '@/components/workspace/version/version-list-state'
import { makeReq } from './dashboard-fixture'

test('跨列快建只在有草稿内容时确认是否更改状态', async ({ onTestFinished }) => {
  const original = useVersionLists.getState()
  onTestFinished(() => { useVersionLists.setState(original); sessionStorage.clear() })
  useVersionLists.setState({ filters: {} })
  sessionStorage.clear()
  await page.viewport(1320, 900)
  await render(<div className="h-dvh"><RequirementPool data={{
    versions: [], projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'manual',
    requirements: [makeReq({ id: 1, title: '退款', versionId: 0 })],
  }} onOpen={vi.fn()} /></div>)
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const title = page.getByRole('textbox', { name: '需求标题' })
  await page.getByRole('tab', { name: '状态看板' }).click()
  await button('在开发中快速添加需求').click()
  await expect.element(title).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  await button('在待开始快速添加需求').click()
  await expect.element(button(/待开始 状态/)).toBeVisible()
  await title.fill('防止重复回调')
  await button('收起草稿').click()
  await button('在开发中快速添加需求').click()
  await button('保留原状态').click()
  await expect.element(button(/待开始 状态/)).toBeVisible()
  await button('收起草稿').click()
  await button('在开发中快速添加需求').click()
  await button('改为开发中').click()
  await expect.element(button(/开发中 状态/)).toBeVisible()
  await expect.element(title).toHaveValue('防止重复回调')
})
