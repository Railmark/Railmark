import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamBotsPage } from '@/components/workspace/team/team-bots-panel'
import { setSkillRegistryAdapterForTest } from '@/lib/bot-skills-client'
import { useTeamStore } from '@/lib/cloud/team-store'

describe('Bot Studio local search & skills.sh registry (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 900)
    window.localStorage.clear()
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  afterEach(() => {
    setSkillRegistryAdapterForTest(undefined)
  })

  it('preserves the Bot draft and both Skill searches while previewing and attaching skills', async () => {
    setSkillRegistryAdapterForTest({
      search: async query => {
        if (!query.includes('react')) return []
        return [
          {
            id: 'vercel-labs/agent-skills/vercel-react-best-practices',
            source: 'vercel-labs/agent-skills',
            skillId: 'vercel-react-best-practices',
            name: 'vercel-react-best-practices',
            installs: 985287,
          },
        ]
      },
      fetch: async () => ({
        source: 'vercel-labs/agent-skills',
        skillId: 'vercel-react-best-practices',
        name: 'React Best Practices',
        summary: 'React and Next.js performance optimization rules',
        instructions: '# React Rules\n\n- **Waterfall**: Avoid sequential awaits.',
        rawMarkdown: '# React Rules\n\n- **Waterfall**: Avoid sequential awaits.',
        url: 'https://skills.sh/vercel-labs/agent-skills/vercel-react-best-practices',
      }),
    })

    await render(
      <div className="h-[820px] w-full">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '新建 Bot', exact: true }).click()
    const name = page.getByRole('textbox', { name: '新建 Bot 名称', exact: true })
    const prompt = page.getByRole('textbox', { name: '新建 Bot 执行规则草案' })
    await name.fill('我手写的专项 Bot')
    await prompt.fill('绝不自动覆盖我输入的规则')
    await page.getByRole('button', { name: /阶段角色/ }).click()
    await page.getByRole('option', { name: '自定义 Bot' }).click()
    await expect.element(name).toHaveValue('我手写的专项 Bot')
    await expect.element(prompt).toHaveValue('绝不自动覆盖我输入的规则')

    const opener = page.getByRole('button', { name: '挂载 / 市场' })
    await opener.click()
    const panel = page.getByRole('complementary', { name: '挂载 Skills 与社区检索' })
    const localTab = panel.getByRole('tab', { name: '本地 Skills' })
    const marketTab = panel.getByRole('tab', { name: 'skills.sh 市场' })
    const localPanel = panel.getByRole('tabpanel', { name: '本地 Skills' })
    const marketPanel = panel.getByRole('tabpanel', { name: 'skills.sh 市场' })
    const localSearch = localPanel.getByRole('textbox', { name: '筛选本地 Skills' })
    const marketSearch = marketPanel.getByRole('textbox', { name: '搜索 skills.sh' })

    await expect.element(localSearch).toHaveFocus()
    const add = localPanel.getByRole('button', { name: '添加', exact: true })
    await add.click()
    const addMenu = page.getByRole('menu', { name: '添加', exact: true })
    await expect.element(addMenu.getByRole('menuitem', { name: '导入 .md' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(add).toHaveFocus()
    await expect.element(panel).toBeVisible()

    await add.click()
    await addMenu.getByRole('menuitem', { name: '新增自定义' }).click()
    const customName = localPanel.getByRole('textbox', { name: /Skill 名称/ })
    await expect.element(customName).toHaveFocus()
    await add.click()
    await expect.element(addMenu).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(add).toHaveFocus()
    await customName.click()
    await userEvent.keyboard('{Escape}')
    await expect.element(customName).not.toBeInTheDocument()
    await expect.element(add).toHaveFocus()
    await expect.element(panel).toBeVisible()

    await localSearch.fill('Oil UI')
    const oil = localPanel.getByRole('checkbox', { name: /Oil UI/ })
    await localPanel.getByRole('button', { name: /查看 Oil UI .* 指令/ }).click()
    await expect.element(oil).not.toBeChecked()
    await expect.element(localPanel.getByText('oil-oil/oil-ui', { exact: true })).toBeVisible()
    await expect.element(localPanel.getByText('TDD 红绿重构')).not.toBeInTheDocument()

    await marketTab.click()
    await marketSearch.fill('react')
    await userEvent.keyboard('{Enter}')
    const source = marketPanel.getByText(/vercel-labs\/agent-skills · 985k/)
    await source.click()
    await expect.element(marketPanel.getByRole('button', { name: '收起 vercel-react-best-practices 文档' }))
      .toHaveAttribute('aria-expanded', 'true')
    await expect.element(marketPanel.getByRole('heading', { name: 'React Rules' })).toBeVisible()
    await marketPanel.getByRole('button', { name: '挂载', exact: true }).click()
    await expect.element(marketPanel.getByRole('button', { name: '已挂载', exact: true })).toHaveAttribute('aria-pressed', 'true')

    await localTab.click()
    await expect.element(localSearch).toHaveValue('Oil UI')
    await localPanel.getByRole('button', { name: '清空本地 Skill 搜索' }).click()
    await expect.element(localPanel.getByText('React Best Practices', { exact: true })).toBeVisible()
    await marketTab.click()
    await expect.element(marketSearch).toHaveValue('react')
    await expect.element(marketPanel.getByRole('heading', { name: 'React Rules' })).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(opener).toHaveFocus()
    await expect.element(prompt).toHaveValue('绝不自动覆盖我输入的规则')

    await page.getByRole('button', { name: '创建并启用 Bot', exact: true }).click()
    await expect.element(page.getByText('我手写的专项 Bot', { exact: true }).first()).toBeVisible()
    await expect.element(page.getByRole('complementary', { name: 'Bot 关联上下文' }).getByText('React Best Practices')).toBeVisible()
  })

  it('virtualizes market results and measures an expanded entry at the end of the list', async () => {
    const clientHeightDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')!
    const clientWidthDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() { return clientHeightDesc.get!.call(this) },
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() { return clientWidthDesc.get!.call(this) },
    })
    try {
      const total = 500
      setSkillRegistryAdapterForTest({
        search: async () => Array.from({ length: total }, (_, index) => ({
          id: `demo/skills/skill-${index + 1}`,
          source: 'demo/skills',
          skillId: `skill-${index + 1}`,
          name: `Skill ${index + 1}`,
          installs: 100,
        })),
        fetch: async (source, skillId) => ({
          source,
          skillId,
          name: skillId,
          summary: 'Registry rules',
          instructions: '# Registry rules\n\n' + '- Verify an acceptance criterion.\n'.repeat(12),
          rawMarkdown: '# Registry rules',
          url: `https://skills.sh/${source}/${skillId}`,
        }),
      })

      await render(<div className="h-[720px] w-full"><TeamBotsPage onOpenWorkflow={vi.fn()} /></div>)
      await page.getByRole('button', { name: '挂载 / 市场', exact: true }).click()
      const panel = page.getByRole('complementary', { name: '挂载 Skills 与社区检索' })
      const marketTab = panel.getByRole('tab', { name: 'skills.sh 市场' })
      await marketTab.click()
      await panel.getByRole('button', { name: 'react', exact: true }).click()

      const grid = panel.getByRole('grid', { name: 'skills.sh 市场' })
      const first = grid.getByText('Skill 1', { exact: true })
      await expect.element(first).toBeVisible()
      expect(grid.getByRole('row').elements().length).toBeLessThan(40)
      const viewport = grid.element()
      viewport.scrollTop = viewport.scrollHeight - viewport.clientHeight

      const preview = grid.getByRole('button', { name: '预览 Skill 500 文档' })
      await expect.element(preview).toBeVisible()
      expect(first.elements()).toHaveLength(0)
      const collapsedHeight = viewport.scrollHeight
      await preview.click()
      await expect.element(grid.getByRole('heading', { name: 'Registry rules' })).toBeVisible()
      await expect.poll(() => viewport.scrollHeight).toBeGreaterThan(collapsedHeight)

      await panel.getByRole('tab', { name: '本地 Skills' }).click()
      await marketTab.click()
      await expect.element(grid.getByRole('button', { name: '收起 Skill 500 文档' })).toBeVisible()
    } finally {
      delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    }
  })
})
