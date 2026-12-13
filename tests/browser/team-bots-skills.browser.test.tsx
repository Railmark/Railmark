import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamBotsPage } from '../../components/workspace/team/team-bots-panel'
import { setSkillRegistryAdapterForTest } from '../../lib/bot-skills-client'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('Bot Studio local search & skills.sh registry (browser)', () => {
  beforeEach(async () => {
    window.localStorage.clear()
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  afterEach(() => {
    setSkillRegistryAdapterForTest(undefined)
  })

  it('preserves user-typed name & prompt across role switch, and searches & mounts skills.sh skills', async () => {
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
      <div className="p-6">
        <TeamBotsPage onOpenWorkflow={vi.fn()} />
      </div>,
    )

    await page.getByRole('button', { name: '新建 Bot' }).click()
    await page.getByLabelText(/Bot 名称/).fill('我手写的专项 Bot')
    await page.getByRole('button', { name: /执行规则/ }).click()
    await page.getByLabelText('执行规则（Prompt）').fill('绝不自动覆盖我输入的规则')

    await page.getByRole('button', { name: /身份与引擎/ }).click()
    await page.getByLabelText('阶段分类').click()
    await page.getByRole('option', { name: '自定义' }).click()
    await expect.element(page.getByLabelText(/Bot 名称/)).toHaveValue('我手写的专项 Bot')

    await page.getByRole('button', { name: '下一步' }).click()
    expect(document.querySelector('.scroll-shadow--vertical')).not.toBeNull()
    const localSearch = page.getByLabelText('筛选本地 Skills')
    await localSearch.fill('Oil UI')
    await expect.element(page.getByText('Oil UI 设计与视觉审查')).toBeVisible()
    await expect.element(page.getByText('TDD 红绿重构')).not.toBeInTheDocument()

    await localSearch.fill('react')
    await page.getByRole('button', { name: /去 skills\.sh 搜索「react」/ }).click()
    await expect.element(page.getByText('vercel-react-best-practices')).toBeVisible()
    expect(document.querySelector('.scroll-shadow--vertical')).not.toBeNull()
    await expect.element(page.getByText('· 985k')).toBeVisible()

    await page.getByRole('button', { name: '预览 vercel-react-best-practices 文档' }).click()
    await expect.element(page.getByRole('heading', { name: 'React Rules' })).toBeVisible()

    await page.getByRole('button', { name: '挂载', exact: true }).click()
    await expect.element(page.getByRole('button', { name: '已挂载', exact: true })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: /本地 \/ 已挂载 \(3\)/ })).toBeVisible()

    await page.getByRole('tab', { name: /本地 \/ 已挂载/ }).click()
    await page.getByLabelText('清空本地 Skill 搜索').click()
    await expect.element(page.getByText('React Best Practices')).toBeVisible()
    await expect.element(page.getByText(/skills\.sh · vercel-labs\/agent-skills/)).toBeVisible()

    await page.getByRole('button', { name: '下一步' }).click()
    await expect.element(page.getByLabelText('执行规则（Prompt）')).toHaveValue('绝不自动覆盖我输入的规则')
    await page.getByRole('button', { name: '创建 Bot' }).click()
    await expect.element(page.getByText('我手写的专项 Bot')).toBeVisible()
    await expect.element(page.getByText('+1')).toBeVisible()
    await expect.element(page.getByTitle(/React Best Practices/)).toBeVisible()
  })
})
