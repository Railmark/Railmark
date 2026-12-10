import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamSquadsPage } from '../../components/workspace/team/team-squads-panel'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('TeamSquadsPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('creates an atomic squad combining humans & bots and adjusts composition via popover', async () => {
    const onOpenWorkflow = vi.fn()
    await render(
      <div className="p-6">
        <TeamSquadsPage onOpenWorkflow={onOpenWorkflow} />
      </div>,
    )

    await expect.element(page.getByText('核心交付小队')).toBeVisible()
    await expect.element(page.getByText('1 个小团队 · 1 位成员 · 3 个 Bot')).toBeVisible()

    await page.getByRole('button', { name: '新建小团队' }).click()
    await page.getByLabelText(/小团队名称/).fill('支付前端小队')
    await page.getByLabelText('编号前缀').fill('PAY')
    await page.getByText('我（本地管理员）').last().click()
    await page.getByText('编码 Bot').last().click()
    await page.getByRole('button', { name: '创建小团队' }).click()

    await expect.element(page.getByText('支付前端小队')).toBeVisible()
    await expect.element(page.getByText('2 个小团队 · 1 位成员 · 3 个 Bot')).toBeVisible()

    await page.getByRole('button', { name: '编入人 / Bot' }).nth(1).click()
    await expect.element(page.getByText('组合「支付前端小队」成员与 Bot')).toBeVisible()
    await page.getByText('测试验收 Bot').last().click()
    await userEvent.keyboard('{Escape}')

    await page.getByRole('button', { name: '删除 支付前端小队' }).click()
    await expect.element(page.getByText('支付前端小队')).not.toBeInTheDocument()

    const createButton = page.getByRole('button', { name: '新建小团队' })
    await createButton.click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(createButton).toHaveFocus()
  })
})
