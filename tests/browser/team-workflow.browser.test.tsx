import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '@/components/workspace/team/team-workflow-canvas'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { setGlobalArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'

describe('TeamWorkflowPage W3 dual-archetype (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    window.localStorage.clear()
    setGlobalArchetype('studio')
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('opens live full-width canvas directly, edits & saves node in floating inspector, and closes with Escape', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()

    const inspector = document.querySelector('[aria-label="节点属性检查器"]')
    expect(inspector?.getAttribute('data-open')).toBe('false')

    await page.getByText('编码 Bot').first().click()
    expect(inspector?.getAttribute('data-open')).toBe('true')

    const titleInput = page.getByLabelText('节点名称')
    await titleInput.fill('编码 Bot Pro')
    await expect.element(page.getByText('未保存改动')).toBeVisible()

    await page.getByRole('button', { name: '保存编排' }).click()
    await expect.element(page.getByRole('button', { name: '已保存' })).toBeVisible()

    await userEvent.keyboard('{Escape}')
    expect(inspector?.getAttribute('data-open')).toBe('false')
  })

  it('protects trigger node, supports adding/deleting bot node via collapsible tool dock, and folds W3-1 directory', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await page.getByText('触发条件').first().click()
    await expect.element(page.getByRole('button', { name: '删除节点' })).not.toBeInTheDocument()

    await page.getByRole('button', { name: 'Bot 节点' }).click()
    const deleteBtn = page.getByRole('button', { name: '删除节点' })
    await expect.element(deleteBtn).toBeVisible()
    await deleteBtn.click()
    expect(document.querySelector('[aria-label="节点属性检查器"]')?.getAttribute('data-open')).toBe('false')

    await expect.element(page.getByText(/已移除节点/)).toBeVisible()
    await page.getByRole('button', { name: '撤销删除' }).click()
    await expect.element(page.getByText('需求分析 Bot').first()).toBeVisible()

    // Collapse & expand W3-1 directory island and bottom-left tool dock
    await page.getByRole('button', { name: '折叠编排流目录' }).click()
    await expect.element(page.getByRole('button', { name: '展开编排流目录' })).toBeVisible()
    await page.getByRole('button', { name: '展开编排流目录' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()

    await page.getByRole('button', { name: '收起画布工具坞' }).click()
    await expect.element(page.getByRole('button', { name: '展开画布工具坞' })).toBeVisible()
    await page.getByRole('button', { name: '展开画布工具坞' }).click()
    await expect.element(page.getByRole('button', { name: '自动排布' })).toBeVisible()
  })

  it('switches to W3-2 horizontal filmstrip deck in island archetype and guards unsaved workflow switches', async () => {
    setGlobalArchetype('island')
    const second = await useTeamStore.getState().createWorkflow('风控评审流', '')
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByRole('navigation', { name: '编排流画廊' })).toBeVisible()
    await page.getByRole('button', { name: /收起流画廊/ }).click()
    await expect.element(page.getByRole('navigation', { name: '编排流画廊' })).not.toBeInTheDocument()
    await page.getByRole('button', { name: /展开流画廊/ }).click()
    await expect.element(page.getByRole('navigation', { name: '编排流画廊' })).toBeVisible()

    await page.getByRole('button', { name: 'Bot 节点' }).click()
    await page.getByRole('button', { name: '打开编排流 ' + second.name }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByText('未保存改动')).not.toBeInTheDocument()
  })

  it('renders EmptyPanel inside dot-grid canvas when a team has no workflows', async () => {
    useTeamStore.setState({ workflows: [] })
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByText('还没有配置编排流')).toBeVisible()
    await page.getByRole('button', { name: '新建编排流' }).click()
    await expect.element(page.getByText('触发条件').first()).toBeVisible()
    await expect.element(page.getByText('未保存改动')).toBeVisible()
    expect(useTeamStore.getState().workflows.length).toBe(0)
  })

  it('asks before switching tabs away from an unsaved workflow editor', async () => {
    await page.viewport(1550, 970)
    useTeamStore.setState({ initialized: false })
    useWorkspace.setState(useWorkspace.getInitialState())
    await useTeamStore.getState().bootstrap()
    await render(<div className="h-dvh"><WorkspaceApp /></div>)

    const organization = page.getByRole('button', { name: '团队与 AI' })
    await expect.element(organization).toBeVisible()
    if (organization.element().getAttribute('aria-expanded') === 'false') await organization.click()
    await page.getByRole('button', { name: /自动化流程/ }).first().click()
    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()

    await page.getByRole('button', { name: 'Bot 节点' }).click()
    await expect.element(page.getByText('未保存改动')).toBeVisible()

    await page.getByRole('button', { name: '需求池', exact: true }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).not.toBeInTheDocument()
  })
})
