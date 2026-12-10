import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamBotsPage } from '../../components/workspace/team/team-bots-panel'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('TeamBotsPage (browser)', () => {
  beforeEach(async () => {
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('filters bots by role tabs, toggles HeroUI Switch, and jumps to workflow', async () => {
    const onOpenWorkflow = vi.fn()
    await render(
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={onOpenWorkflow} />
      </div>,
    )

    await expect.element(page.getByText('3 个可用 · 0 个停用')).toBeVisible()

    const coderSwitch = page.getByRole('switch', { name: '切换 编码 Bot 启用状态' })
    await expect.element(coderSwitch).toBeChecked()
    const switchLabel = coderSwitch.element().closest('[data-slot="switch-content"]')
    if (!switchLabel) throw new Error('Expected HeroUI Switch.Content label wrapper')
    await page.elementLocator(switchLabel).click()
    await expect.element(coderSwitch).not.toBeChecked()
    await expect.element(page.getByText('2 个可用 · 1 个停用')).toBeVisible()

    await page.getByRole('tab', { name: '自定义' }).click()
    await expect.element(page.getByText('当前筛选下没有匹配的 Bot')).toBeVisible()
    await page.getByRole('button', { name: '查看全部 Bot' }).click()
    await expect.element(page.getByText('需求分析 Bot').first()).toBeVisible()

    await page.getByRole('button', { name: /被 1 条编排流引用/ }).first().click()
    expect(onOpenWorkflow).toHaveBeenCalledTimes(1)
  })

  it('preserves custom prompt when editing a bot and switching role select', async () => {
    await render(
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '编辑' }).first().click()
    const promptInput = page.getByLabelText('执行规则（Prompt）')
    await promptInput.fill('保留我自定义的审查规则')

    await page.getByLabelText('职责角色').click()
    await page.getByRole('option', { name: /编码 Bot/ }).click()

    await expect.element(promptInput).toHaveValue('保留我自定义的审查规则')
    await page.getByRole('button', { name: '保存 Bot' }).click()
    await expect.element(page.getByText('保留我自定义的审查规则')).toBeVisible()
  })
})
