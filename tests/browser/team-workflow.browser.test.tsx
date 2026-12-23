import { beforeEach, describe, expect, it } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { TeamWorkflowPage } from '@/components/workspace/team/team-workflow-canvas'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useWorkspace } from '@/lib/workspace-store'

async function openFirstWorkflow(): Promise<void> {
  await page.getByRole('button', { name: /^打开编排流/ }).first().click()
  await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
}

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

    await openFirstWorkflow()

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

    await openFirstWorkflow()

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
  })

  it('shows the workflow name without a switch dropdown or create button in the editor', async () => {
    const { workflows } = useTeamStore.getState()
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await openFirstWorkflow()
    await expect.element(page.getByText(workflows[0].name, { exact: true }).first()).toBeVisible()
    await expect.element(page.getByRole('button', { name: /选择编排流/ })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '新建流' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: '返回列表' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '重命名编排流' })).toBeVisible()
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
    await expect.element(page.getByText('未保存改动')).toBeVisible()
    expect(useTeamStore.getState().workflows.length).toBe(0)
  })
})


describe('TeamWorkflowPage gallery (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('shows workflow cards first and opens the chosen workflow editor', async () => {
    const { workflows } = useTeamStore.getState()
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    expect(document.querySelector('.react-flow')).toBeNull()
    await page.getByRole('button', { name: '打开编排流 ' + workflows[0].name }).click()
    await expect.element(page.getByText('触发条件').first()).toBeVisible()

    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '打开编排流 ' + workflows[0].name })).toHaveFocus()
  })

  it('opens the targeted workflow editor directly and returns to the gallery', async () => {
    const { workflows } = useTeamStore.getState()
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage initialWorkflowId={workflows[0].id} />
      </div>,
    )

    await expect.element(page.getByText('触发条件').first()).toBeVisible()
    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
  })

  it('creates a workflow from the gallery and opens its editor', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    const countBefore = useTeamStore.getState().workflows.length
    await page.getByRole('button', { name: '新建流' }).click()
    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
    await expect.element(page.getByText('自定义编排流 2', { exact: true })).toBeVisible()
    await expect.element(page.getByText('未保存改动')).toBeVisible()
    expect(useTeamStore.getState().workflows.length).toBe(countBefore)

    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
    expect(useTeamStore.getState().workflows.length).toBe(countBefore)
    expect(page.getByRole('button', { name: '打开编排流 自定义编排流 2' }).query()).toBeNull()

    await page.getByRole('button', { name: '新建流' }).click()
    await page.getByRole('button', { name: '保存编排' }).click()
    await expect.poll(() => useTeamStore.getState().workflows.length).toBe(countBefore + 1)
    await expect.element(page.getByText('未保存改动')).not.toBeInTheDocument()
    await expect.element(page.getByText('未保存改动')).not.toBeInTheDocument()
    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByRole('button', { name: '打开编排流 自定义编排流 2' })).toBeVisible()
  })

  it('asks before going back to the gallery with unsaved edits', async () => {
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    await openFirstWorkflow()
    await page.getByRole('button', { name: 'Bot 节点' }).click()
    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '继续编辑' }).click()
    await expect.element(page.getByText('未保存改动')).toBeVisible()

    await page.getByRole('button', { name: '返回列表' }).click()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
  })
})


describe('TeamWorkflowPage tab switch guard (browser)', () => {
  it('asks before switching tabs away from an unsaved workflow editor', async () => {
    await page.viewport(1550, 970)
    useTeamStore.setState({ initialized: false })
    useWorkspace.setState(useWorkspace.getInitialState())
    await useTeamStore.getState().bootstrap()
    await render(<div className="h-dvh"><WorkspaceApp /></div>)

    const organization = page.getByRole('button', { name: '组织与 Bot' })
    await expect.element(organization).toBeVisible()
    if (organization.element().getAttribute('aria-expanded') === 'false') await organization.click()
    await page.getByRole('button', { name: /编排流/ }).first().click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()

    await openFirstWorkflow()
    await page.getByRole('button', { name: 'Bot 节点' }).click()
    await expect.element(page.getByText('未保存改动')).toBeVisible()

    await page.getByRole('button', { name: '需求池', exact: true }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).toBeVisible()
    await page.getByRole('button', { name: '继续编辑' }).click()
    await expect.element(page.getByText('未保存改动')).toBeVisible()

    await page.getByRole('button', { name: '需求池', exact: true }).click()
    await page.getByRole('button', { name: '放弃修改' }).click()
    await expect.element(page.getByText('放弃未保存的修改？')).not.toBeInTheDocument()
    expect(document.querySelector('[aria-label="编排流工作台"]')).toBeNull()
  })

  it('opens the workflow editor directly from the organization page and goes back to the gallery', async () => {
    await page.viewport(1550, 970)
    useTeamStore.setState({ initialized: false })
    useWorkspace.setState(useWorkspace.getInitialState())
    await useTeamStore.getState().bootstrap()
    await render(<div className="h-dvh"><WorkspaceApp /></div>)

    const organization = page.getByRole('button', { name: '组织与 Bot' })
    await expect.element(organization).toBeVisible()
    if (organization.element().getAttribute('aria-expanded') === 'false') await organization.click()
    await page.getByRole('button', { name: '团队与成员' }).click()
    const { squads, workflows } = useTeamStore.getState()
    useTeamStore.setState({ squads: squads.map((s, i) => i === 0 ? { ...s, defaultWorkflowId: workflows[0].id } : s) })
    await page.getByRole('button', { name: workflows[0].name, exact: true }).first().click()
    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
    expect(document.querySelector('[aria-label="编排流列表"]')).toBeNull()

    await page.getByRole('button', { name: '返回列表' }).click()
    await expect.element(page.getByRole('list', { name: '编排流列表' })).toBeVisible()
  })
})


describe('Workflow gallery thumbnails (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('draws a graph thumbnail on each card and still opens the card on click', async () => {
    const { workflows } = useTeamStore.getState()
    const base = workflows[0]
    useTeamStore.setState({ workflows: [
      base,
      { ...base, id: 901, name: '空编排流', isDefault: false, nodes: [], edges: [] },
      { ...base, id: 902, name: '停用编排流', isDefault: false, enabled: false },
    ] })
    await render(
      <div className="h-[780px] w-[1120px] p-4">
        <TeamWorkflowPage />
      </div>,
    )

    const list = page.getByRole('list', { name: '编排流列表' })
    await expect.element(list).toBeVisible()
    expect(document.querySelectorAll('[data-workflow-thumbnail="graph"]').length).toBe(1)
    expect(document.querySelectorAll('[data-workflow-thumbnail="empty"]').length).toBe(1)
    expect(document.querySelectorAll('[data-workflow-thumbnail="disabled"]').length).toBe(1)
    const graph = document.querySelector('[data-workflow-thumbnail="graph"] svg')!
    expect(graph.querySelectorAll('rect').length).toBe(base.nodes.length * 2)
    expect(graph.querySelectorAll('path[stroke^="var(--wf-edge"]').length).toBe(base.edges.length)
    expect(graph.getAttribute('aria-hidden') ?? graph.closest('[aria-hidden]')?.getAttribute('aria-hidden')).toBe('true')

    await page.getByRole('button', { name: '打开编排流 ' + base.name }).click()
    await expect.element(page.getByRole('button', { name: '保存编排' })).toBeVisible()
  })
})
