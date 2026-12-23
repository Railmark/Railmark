import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamBotsPage } from '@/components/workspace/team/team-bots-panel'
import { setSkillRegistryAdapterForTest } from '@/lib/bot-skills-client'
import { useTeamStore } from '@/lib/cloud/team-store'

describe('F2 Bot Studio (browser)', () => {
  const { toggleSquadActor, toggleBot } = useTeamStore.getState()
  beforeEach(async () => {
    await page.viewport(1280, 900)
    window.localStorage.clear()
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  afterEach(() => {
    setSkillRegistryAdapterForTest(undefined)
    useTeamStore.setState({ toggleSquadActor, toggleBot })
  })

  it('groups the directory without toolbar tabs and filters it by search and runner', async () => {
    const onOpenWorkflow = vi.fn()
    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={onOpenWorkflow} />
      </div>,
    )

    await expect.element(page.getByRole('tablist', { name: '按角色筛选 Bot' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('textbox', { name: 'Bot 名称' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '编辑 Bot 名称' })).toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /阶段角色/ })).not.toBeInTheDocument()

    const toggleBtn = page.getByRole('button', { name: '已启用', exact: true })
    await toggleBtn.click()
    await expect.element(page.getByRole('button', { name: '已停用', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '已停用', exact: true }).click()
    await expect.element(page.getByRole('button', { name: '已启用', exact: true })).toBeVisible()

    const searchInput = page.getByRole('searchbox', { name: '搜索 Bot' })
    await expect.element(searchInput).toBeVisible()
    await searchInput.fill('编码')
    await expect.element(page.getByRole('button', { name: /编码 Bot/ })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('button', { name: /需求分析 Bot/ })).toBeVisible()

    const filterBtn = page.getByRole('button', { name: /按执行引擎筛选/ })
    const filterValueEl = filterBtn.element().querySelector('.select__value')!
    const filterIndEl = filterBtn.element().querySelector('.select__indicator')!
    expect(filterValueEl.getBoundingClientRect().right).toBeLessThanOrEqual(filterIndEl.getBoundingClientRect().left + 1)
    await filterBtn.click()
    await page.getByRole('option', { name: /OpenCode/ }).click()
    await expect.element(page.getByRole('button', { name: /需求分析 Bot/ })).not.toBeInTheDocument()
    await page.getByRole('button', { name: '查看全部 Bot' }).click()

    await page.getByRole('button', { name: /标准研发三段流/ }).first().click()
    expect(onOpenWorkflow).toHaveBeenCalledTimes(1)
  })

  it('preserves unsaved per-bot drafts across selection switches and saves cleanly', async () => {
    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '编辑 Bot 名称' }).click()
    const nameInput = page.getByRole('textbox', { name: 'Bot 名称' })
    await nameInput.fill('需求分析 Bot (草稿)')
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('textbox', { name: 'Bot 名称' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).toBeVisible()

    await page.getByRole('button', { name: /编码 Bot/ }).click()
    await expect.element(page.getByText('编码 Bot', { exact: true }).first()).toBeVisible()

    await page.getByRole('button', { name: /需求分析 Bot \(草稿\)/ }).click()
    await page.getByRole('button', { name: '编辑 Bot 名称' }).click()
    await expect.element(nameInput).toHaveValue('需求分析 Bot (草稿)')
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('button', { name: '编辑 Bot 名称' })).toHaveFocus()

    await page.getByRole('button', { name: '恢复原值', exact: true }).click()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).not.toBeInTheDocument()

    const prompt = page.getByRole('textbox', { name: 'Bot 执行规则 Prompt' })
    await prompt.fill('严格按 AC 编号核对源码行号证据。')
    await page.getByRole('button', { name: /^保存修改/ }).click()
    await expect.element(page.getByRole('button', { name: /^保存修改/ })).not.toBeInTheDocument()
    await expect.element(prompt).toHaveValue('严格按 AC 编号核对源码行号证据。')
  })

  it('supports F2 bottom Composer Pod engine popover, guardrails, composed preview, and AI polish', async () => {
    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    const engineBtn = page.getByRole('button', { name: '配置执行器与模型' })
    const autoTriggerBtn = page.getByRole('button', { name: '自动唤醒', exact: true })
    expect(Math.abs(engineBtn.element().getBoundingClientRect().top - autoTriggerBtn.element().getBoundingClientRect().top)).toBeLessThan(12)
    const footEl = page.getByRole('group', { name: '执行器与唤醒配置' }).element()
    const wellEl = footEl.parentElement!
    expect(Math.abs(footEl.getBoundingClientRect().left - wellEl.getBoundingClientRect().left)).toBeLessThanOrEqual(1)
    expect(Math.abs(footEl.getBoundingClientRect().right - wellEl.getBoundingClientRect().right)).toBeLessThanOrEqual(1)
    await engineBtn.click()
    const cfgDialog = page.getByRole('dialog', { name: '配置执行器与模型' })
    await expect.element(cfgDialog).toBeVisible()
    expect(cfgDialog.element().closest('.popover')).not.toBeNull()
    const copyBtn = page.getByRole('button', { name: '复制指令', exact: true })
    expect(copyBtn.element().textContent?.trim()).toBe('')
    const doneBtn = cfgDialog.getByRole('button', { name: '完成配置', exact: true })
    const doneRect = doneBtn.element().getBoundingClientRect()
    const footRect = doneBtn.element().parentElement!.getBoundingClientRect()
    expect(footRect.right - doneRect.right).toBeLessThanOrEqual(24)
    expect(doneRect.left).toBeGreaterThan(footRect.left + footRect.width / 2)
    await cfgDialog.getByRole('button', { name: 'Claude Code', exact: true }).click()
    const effort = cfgDialog.getByRole('slider', { name: '思考等级' })
    await expect.element(effort).toHaveAttribute('aria-valuetext', '默认')
    const rangeInput = effort.element() as HTMLInputElement
    rangeInput.focus()
    await userEvent.keyboard('{End}')
    await expect.element(effort).toHaveAttribute('aria-valuetext', '极高')
    await cfgDialog.getByRole('textbox', { name: '自定义模型 ID' }).fill('claude-haiku-4-5')
    await expect.element(effort).toHaveAttribute('aria-valuetext', '高')
    await expect.element(effort).toHaveAttribute('max', '4')
    await doneBtn.click()
    await expect.element(cfgDialog).not.toBeInTheDocument()
    await expect.element(engineBtn).toHaveFocus()
    await expect.element(engineBtn.getByText(/高思考/)).toBeVisible()

    await page.getByRole('button', { name: '自动唤醒', exact: true }).click()
    await expect.element(page.getByRole('button', { name: '自动唤醒', exact: true })).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('tab', { name: /生效合成预览/ }).click()
    await expect.element(page.getByLabelText('生效合成预览指令')).toBeVisible()
    await page.getByRole('tab', { name: /规则编辑/ }).click()

    await page.getByRole('button', { name: /AI 润色规则/ }).click()
    await expect.element(page.getByLabelText('AI 润色建议')).toBeVisible()
    await page.getByRole('button', { name: /应用润色结果/ }).click()
    await expect.element(page.getByLabelText('AI 润色建议')).not.toBeInTheDocument()
  })

  it('opens borderless Avatar Studio popover, validates Custom JSON, and restores focus on Escape', async () => {
    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    const avatarTrigger = page.getByRole('button', { name: '定制 Bot 3D 形象' })
    await avatarTrigger.click()
    const dialog = page.getByRole('dialog', { name: /定制 .* 形象/ })
    await expect.element(dialog).toBeVisible()

    await dialog.getByRole('option', { name: '护栏盾' }).click()
    await dialog.getByRole('button', { name: '自定义 Avatar JSON' }).click()
    const jsonInput = dialog.getByRole('textbox', { name: '编辑自定义 Avatar JSON' })
    await jsonInput.fill('{bad json')
    await expect.element(dialog.getByText(/✓ Schema 合法/)).not.toBeInTheDocument()

    await userEvent.keyboard('{Escape}')
    await expect.element(dialog).not.toBeInTheDocument()
    await expect.element(avatarTrigger).toHaveFocus()
  })

  it('resumes drafts, retries assignment without another insert, and keeps failed disables actionable', async () => {
    const assign = vi.fn(toggleSquadActor).mockRejectedValueOnce(new Error('加入失败'))
    const enable = vi.fn(toggleBot).mockRejectedValueOnce(new Error('停用失败'))
    useTeamStore.setState({ toggleSquadActor: assign, toggleBot: enable })
    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '新建 Bot' }).click()
    await expect.element(page.getByRole('button', { name: /阶段角色/ })).toBeVisible()
    await page.getByRole('textbox', { name: '新建 Bot 名称' }).fill('临时审计 Bot')
    await page.getByRole('button', { name: '放弃草稿', exact: true }).click()
    await page.getByRole('alertdialog', { name: '放弃这份新建草稿？' }).getByRole('button', { name: '继续编辑' }).click()
    await expect.element(page.getByRole('textbox', { name: '新建 Bot 名称' })).toHaveValue('临时审计 Bot')
    await page.getByRole('button', { name: /编码 Bot/ }).click()
    await expect.element(page.getByRole('button', { name: /新建草稿 · 临时审计 Bot/ })).toBeVisible()

    await page.getByRole('button', { name: /新建草稿 · 临时审计 Bot/ }).click()
    await expect.element(page.getByRole('textbox', { name: '新建 Bot 名称' })).toHaveValue('临时审计 Bot')
    await page.getByRole('button', { name: /CORE.*核心交付小队/ }).click()
    await page.getByRole('button', { name: '创建并启用 Bot' }).click()
    await expect.element(page.getByText('临时审计 Bot', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: '重试加入' }).click()
    await expect.element(page.getByRole('button', { name: '重试加入' })).not.toBeInTheDocument()
    const created = useTeamStore.getState().actors.filter(actor => actor.displayName === '临时审计 Bot')
    expect(created).toHaveLength(1)
    expect(assign).toHaveBeenCalledTimes(2)
    expect(assign.mock.calls[0]).toEqual(assign.mock.calls[1])

    await page.getByRole('button', { name: '移除 Bot' }).click()
    const removeDialog = page.getByRole('alertdialog', { name: /移除 Bot「临时审计 Bot」/ })
    await expect.element(removeDialog).toBeVisible()
    await removeDialog.getByRole('button', { name: '改为停用（保留绑定）' }).click()
    await expect.element(removeDialog.getByText('停用失败')).toBeVisible()
    await removeDialog.getByRole('button', { name: '改为停用（保留绑定）' }).click()
    await expect.element(page.getByRole('button', { name: '已停用', exact: true })).toBeVisible()

    await page.getByRole('button', { name: '移除 Bot' }).click()
    await page.getByRole('alertdialog', { name: /移除 Bot「临时审计 Bot」/ }).getByRole('button', { name: '确认永久移除' }).click()
    await expect.element(page.getByRole('button', { name: /临时审计 Bot/ })).not.toBeInTheDocument()
  })
})
