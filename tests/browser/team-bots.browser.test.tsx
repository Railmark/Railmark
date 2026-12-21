import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { BotStepper } from '@/components/workspace/team/bot-stepper'
import { TeamBotsPage } from '@/components/workspace/team/team-bots-panel'
import { useTeamStore } from '@/lib/cloud/team-store'

describe('TeamBotsPage (browser)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('keeps every stage label visible at 320px even when only one stage is available', async () => {
    await page.viewport(320, 700)
    const select = vi.fn()
    await render(<div className="p-6"><BotStepper step={0} totalSkills={128} canJump={false} onSelect={select} /></div>)

    const stages = page.getByRole('navigation', { name: '配置步骤' })
    await expect.element(stages.getByRole('button', { name: '执行规则' })).toBeDisabled()
    const labels = ['身份与引擎', '挂载 Skills', '执行规则']
    for (const name of labels) {
      const text = stages.getByText(name, { exact: name !== '挂载 Skills' }).element()
      const range = document.createRange()
      range.selectNodeContents(text)
      const box = text.closest('button')!.getBoundingClientRect()
      for (const line of range.getClientRects()) {
        expect(line.width).toBeGreaterThan(1)
        expect(line.left).toBeGreaterThanOrEqual(box.left - 1)
        expect(line.right).toBeLessThanOrEqual(box.right + 1)
      }
    }
    expect(select).not.toHaveBeenCalled()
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

    await page.getByRole('tab', { name: /自定义/ }).click()
    await expect.element(page.getByText('当前筛选下没有匹配的 Bot')).toBeVisible()
    await page.getByRole('button', { name: '查看全部 Bot' }).click()
    await expect.element(page.getByText('需求分析 Bot').first()).toBeVisible()

    await page.getByRole('button', { name: /被 1 条编排流引用/ }).first().click()
    expect(onOpenWorkflow).toHaveBeenCalledTimes(1)
  })

  it('edits decoupled role label, runner, model select, and preserves custom prompt across steps', async () => {
    await render(
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '编辑' }).first().click()
    await expect.element(page.getByLabelText(/生效范围：.*1 条编排流/)).toBeVisible()

    await page.getByLabelText('职责标签').fill('前沿架构师')
    await page.getByLabelText('执行引擎').click()
    await page.getByRole('option', { name: /OpenCode/ }).click()
    await page.getByRole('button', { name: /模型/ }).click()
    await page.getByRole('option', { name: /GPT-5\.4/ }).click()
    await expect.element(page.getByRole('button', { name: /模型/ })).toHaveTextContent('GPT-5.4')
    await page.getByRole('button', { name: /模型/ }).click()
    await page.getByRole('option', { name: /DeepSeek R1/ }).click()
    await expect.element(page.getByRole('button', { name: /模型/ })).toHaveTextContent('DeepSeek R1')
    await page.getByRole('tab', { name: '极高', exact: true }).click()
    await expect.element(page.getByRole('tab', { name: '极高', exact: true })).toHaveAttribute('aria-selected', 'true')

    await page.getByRole('button', { name: /执行规则/ }).click()
    const promptInput = page.getByLabelText('执行规则（Prompt）')
    await promptInput.fill('保留我自定义的审查规则')

    await page.getByRole('button', { name: /身份与引擎/ }).click()
    await page.getByLabelText('阶段分类').click()
    await page.getByRole('option', { name: '编码实现' }).click()

    await page.getByRole('button', { name: /执行规则/ }).click()
    await expect.element(promptInput).toHaveValue('保留我自定义的审查规则')
    await page.getByRole('button', { name: '保存 Bot' }).click()

    await expect.element(page.getByText('前沿架构师')).toBeVisible()
    await expect.element(page.getByText('OpenCode').first()).toBeVisible()
    await expect.element(page.getByText('deepseek/deepseek-reasoner')).toBeVisible()
    await expect.element(page.getByText('极高思考')).toBeVisible()
    await expect.element(page.getByText('保留我自定义的审查规则')).toBeVisible()

    await page.getByRole('button', { name: '编辑' }).first().click()
    await expect.element(page.getByRole('tab', { name: '极高', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('button', { name: '关闭', exact: true }).click()
  })

  it('supports AI assist, custom model fallback, stepped MIT/custom skills, creation, and Escape restore', async () => {
    await render(
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    const createButton = page.getByRole('button', { name: '新建 Bot' })
    await createButton.click()
    await expect.element(page.getByRole('dialog', { name: '新建 Bot 机器' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: /1.*身份与引擎/ })).toHaveAttribute('aria-current', 'step')

    await page.getByRole('button', { name: 'AI 生成' }).click()
    await page.getByRole('button', { name: '生成配置' }).click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('请先描述希望这个 Bot 承担什么职责')

    await page.getByLabelText('描述想要的 Bot').fill('帮我建一个负责 React 前端页面与动效精修的 Bot')
    await page.getByRole('button', { name: '生成配置' }).click()

    await expect.element(page.getByLabelText('职责标签')).toHaveValue('前端 UI / 动效精修')
    await expect.element(page.getByRole('button', { name: /挂载 Skills.*\(1\)/ })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '看 Skills' })).toBeVisible()

    await page.getByRole('button', { name: '撤销填充' }).click()
    await expect.element(page.getByRole('button', { name: /挂载 Skills.*\(2\)/ })).toBeVisible()

    await page.getByRole('button', { name: 'AI 生成' }).click()
    await page.getByRole('button', { name: '生成配置' }).click()
    await page.getByRole('tab', { name: '极高', exact: true }).click()
    await page.getByRole('button', { name: /执行引擎/ }).click()
    await page.getByRole('option', { name: /xAI Grok API/ }).click()
    await expect.element(page.getByRole('tab', { name: '极高', exact: true })).not.toBeInTheDocument()
    await expect.element(page.getByRole('tab', { name: '高', exact: true })).toHaveAttribute('aria-selected', 'true')

    await page.getByRole('button', { name: /执行引擎/ }).click()
    await page.getByRole('option', { name: /Claude Code/ }).click()
    await page.getByRole('button', { name: /模型/ }).click()
    await page.getByRole('option', { name: /自定义模型 ID/ }).click()
    const customModelInput = page.getByRole('textbox', { name: '自定义模型 ID' })
    await customModelInput.fill('temp-custom')
    await customModelInput.fill('')
    await expect.element(customModelInput).toBeVisible()
    await customModelInput.fill('deepseek-v3-custom')

    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByRole('button', { name: /挂载 Skills/ })).toHaveAttribute('aria-current', 'step')

    await page.getByText('TDD 红绿重构').click()
    await page.getByRole('button', { name: '新增自定义' }).click()
    await page.getByLabelText(/Skill 名称/).fill('API 契约守卫')
    await page.getByLabelText(/Skill 指令正文/).fill('严禁破坏现有对外接口契约。')
    await page.getByRole('button', { name: '添加 Skill' }).click()
    await expect.element(page.getByRole('button', { name: /挂载 Skills.*\(3\)/ })).toBeVisible()

    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByRole('button', { name: /执行规则/ })).toHaveAttribute('aria-current', 'step')

    const summaryGuardChip = page.getByRole('button', { name: '禁止越权 & 输出清单' })
    await expect.element(summaryGuardChip).toHaveAttribute('aria-pressed', 'false')
    await summaryGuardChip.click()
    await expect.element(summaryGuardChip).toHaveAttribute('aria-pressed', 'true')
    const promptInput = page.getByLabelText('执行规则（Prompt）')
    expect((promptInput.element() as HTMLTextAreaElement).value).toContain('输出改动文件清单')
    await summaryGuardChip.click()
    await expect.element(summaryGuardChip).toHaveAttribute('aria-pressed', 'false')
    await summaryGuardChip.click()
    await expect.element(summaryGuardChip).toHaveAttribute('aria-pressed', 'true')

    await page.getByRole('button', { name: /已生效完整指令预览/ }).click()
    await expect.element(page.getByRole('heading', { name: '挂载 Skills' })).toBeVisible()
    expect(document.querySelector('.scroll-shadow--vertical')).not.toBeNull()
    await page.getByRole('button', { name: '原文' }).click()
    await expect.element(page.getByText(/# 挂载 Skills/)).toBeVisible()

    await page.getByRole('button', { name: '创建 Bot' }).click()
    await expect.element(page.getByText('4 个可用 · 0 个停用')).toBeVisible()
    await expect.element(page.getByText('Oil UI').first()).toBeVisible()
    await expect.element(page.getByText('deepseek-v3-custom')).toBeVisible()
    await expect.element(page.getByText('高思考')).toBeVisible()
    await expect.element(page.getByRole('switch', { name: '切换 前端 UI 精修 Bot 启用状态' })).toBeChecked()

    await createButton.click()
    await expect.element(page.getByRole('dialog', { name: '新建 Bot 机器' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog', { name: '新建 Bot 机器' })).not.toBeInTheDocument()
    await expect.element(createButton).toHaveFocus()
  })

  it('requires secondary confirmation dialog with workflow impact before removing a bot', async () => {
    await render(
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    const removeTrigger = page.getByRole('button', { name: '移除 需求分析 Bot' })
    await removeTrigger.click()
    const confirmDialog = page.getByRole('alertdialog', { name: '移除 Bot「需求分析 Bot」？' })
    await expect.element(confirmDialog).toBeVisible()
    await expect.element(confirmDialog.getByText(/标准研发三段流/)).toBeVisible()

    await confirmDialog.getByRole('button', { name: '取消' }).click()
    await expect.element(confirmDialog).not.toBeInTheDocument()
    await expect.element(removeTrigger).toHaveFocus()
    await expect.element(page.getByText('3 个可用 · 0 个停用')).toBeVisible()

    await removeTrigger.click()
    await page.getByRole('alertdialog', { name: '移除 Bot「需求分析 Bot」？' }).getByRole('button', { name: '确认移除' }).click()
    await expect.element(page.getByText('2 个可用 · 0 个停用')).toBeVisible()
    await expect.element(page.getByText('需求分析 Bot')).not.toBeInTheDocument()
  })
})
