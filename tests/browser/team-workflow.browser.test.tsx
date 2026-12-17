import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '../../components/workspace/team/team-workflow-canvas'
import { useTeamStore } from '../../lib/cloud/team-store'

describe('TeamWorkflowPage (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('opens slide-out inspector on node click, edits & saves workflow, and closes with Escape', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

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

  it('protects trigger node from deletion and supports adding and deleting custom bot node', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await page.getByText('触发条件').first().click()
    await expect.element(page.getByRole('button', { name: '删除节点' })).not.toBeInTheDocument()

    await page.getByRole('button', { name: '+ Bot 节点' }).click()
    const deleteBtn = page.getByRole('button', { name: '删除节点' })
    await expect.element(deleteBtn).toBeVisible()
    await deleteBtn.click()
    expect(document.querySelector('[aria-label="节点属性检查器"]')?.getAttribute('data-open')).toBe('false')

    await expect.element(page.getByText(/已移除节点/)).toBeVisible()
    await page.getByRole('button', { name: '撤销删除' }).click()
    await expect.element(page.getByText('需求分析 Bot').first()).toBeVisible()
  })

  it('prompts discard confirmation when switching workflows with unsaved edits', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await page.getByRole('button', { name: '新建流' }).click()
    await page.getByRole('button', { name: '+ Bot 节点' }).click()
    await page.getByRole('button', { name: /选择编排流/ }).click()
    await page.getByRole('option').first().click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '继续编辑' }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).not.toBeInTheDocument()
  })

  it('renders EmptyPanel when a team has no workflows', async () => {
    useTeamStore.setState({ workflows: [] })
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByText('还没有配置编排流')).toBeVisible()
    await page.getByRole('button', { name: '新建编排流' }).click()
    await expect.element(page.getByText('触发条件').first()).toBeVisible()
  })
})
