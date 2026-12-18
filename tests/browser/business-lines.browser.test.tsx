import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dashboard } from '../../components/workspace/dashboard/dashboard'
import { DirectionEditorDialog } from '../../components/workspace/direction/direction-editor-dialog'
import { DirectionView } from '../../components/workspace/direction/direction-view'
import { RequirementProperties } from '../../components/workspace/requirement/requirement-properties'
import { SidebarDirections } from '../../components/workspace/sidebar/sidebar-directions'
import { SidebarProvider } from '../../components/ui/sidebar-provider'
import { useVersionLists } from '../../components/workspace/version/version-list-state'
import { VersionView } from '../../components/workspace/version/version-view'
import { useBusinessLines } from '../../lib/business-lines'
import type { Delivery, Project, Requirement, Version, Workspace } from '../../lib/mygo'
import { useWorkspace } from '../../lib/workspace-store'

function makeProject(id: number, name: string): Project {
  return {
    id,
    name,
    sortOrder: id,
    defaultGroup: 'frontend',
    defaultBaseBranch: 'main',
    branchPrefix: 'feat/',
    verifyCommand: 'npm run ci',
    directories: [{ id: id * 10, projectId: id, path: `/repo/${name}`, remote: 'origin' }],
  }
}

function makeDelivery(project: Project, branch: string): Delivery {
  return {
    directoryId: project.directories[0].id,
    projectId: project.id,
    projectName: project.name,
    path: project.directories[0].path,
    group: 'frontend',
    state: 'in_progress',
    branch,
    baseBranch: 'main',
    pushTarget: 'origin',
    conflicts: [],
  }
}

function makeVersion(id: number, name: string, releaseDate = '2026-12-24'): Version {
  return {
    id,
    name,
    state: 'open',
    startDate: '2026-12-01',
    releaseDate,
    description: '',
    sortOrder: id,
    pinned: false,
    health: 'on_track',
  }
}

function makeReq(partial: Partial<Requirement> & { id: number, versionId: number, key: string, title: string }): Requirement {
  return {
    parentId: 0,
    category: 'business',
    direction: '',
    squadId: 0,
    workflowId: 0,
    state: 'todo',
    priority: 'medium',
    assignee: '',
    labels: [],
    sortOrder: partial.id,
    background: '',
    implementation: '',
    scope: '',
    acceptance: '',
    sourceUrl: '',
    updatedAt: '2026-12-16T08:00:00Z',
    latestLog: '',
    projects: [],
    ...partial,
  }
}

describe('Multi-business-line views and inline picker (browser)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    useBusinessLines.setState({ catalog: [] })
    useVersionLists.setState({ filters: {}, openRows: {} })
    useWorkspace.setState({ data: null, error: '', activeDirection: '' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('renders SidebarDirections, cross-version DirectionView list/board/calendar across versions', async () => {
    await page.viewport(1280, 800)
    const project = makeProject(1, 'railmark-core')
    const v1 = makeVersion(10, 'v2.5.0', '2026-12-22')
    const v2 = makeVersion(11, 'v2.6.0', '2026-12-30')
    const requirements = [
      makeReq({ id: 1, versionId: 10, key: 'RM-1', title: '核对跨仓订单闭环', direction: '核心交易', state: 'in_progress', projects: [makeDelivery(project, 'feat/trade-loop')] }),
      makeReq({ id: 2, versionId: 11, key: 'RM-2', title: '重构结账风控流', direction: '核心交易', state: 'todo', projects: [makeDelivery(project, 'feat/risk-flow')] }),
      makeReq({ id: 3, versionId: 10, key: 'RM-3', title: '接入账单对账任务', direction: '支付结算', state: 'done', projects: [makeDelivery(project, 'feat/pay-recon')] }),
    ]
    const onSelect = vi.fn()
    const onOpenVersion = vi.fn()

    await render(
      <SidebarProvider>
        <div className="grid grid-cols-[15rem_minmax(0,1fr)] gap-4 p-4">
          <SidebarDirections
            requirements={requirements}
            activeDirection="核心交易"
            directionActive
            onSelect={onSelect}
            onNewDirection={vi.fn()}
          />
          <DirectionView
            direction="核心交易"
            versions={[v1, v2]}
            versionSortMode="custom"
            requirements={requirements}
            projects={[project]}
            onCreateRequirement={vi.fn()}
            onEditDirection={vi.fn()}
            onOpenRequirement={vi.fn()}
            onOpenVersion={onOpenVersion}
            onSelectDirection={onSelect}
            onProject={vi.fn()}
            onGit={vi.fn()}
          />
        </div>
      </SidebarProvider>,
    )

    await expect.element(page.getByRole('button', { name: /核心交易/ })).toBeVisible()
    await expect.element(page.getByRole('button', { name: /支付结算/ })).toBeVisible()
    await expect.element(page.getByText('跨 2 个版本')).toBeVisible()
    await expect.element(page.getByText('核对跨仓订单闭环').first()).toBeVisible()
    await expect.element(page.getByText('重构结账风控流').first()).toBeVisible()
    await expect.element(page.getByText('接入账单对账任务')).not.toBeInTheDocument()

    await page.getByRole('button', { name: /支付结算/ }).click()
    expect(onSelect).toHaveBeenCalledWith('支付结算')

    await page.getByRole('button', { name: '进入版本' }).first().click()
    expect(onOpenVersion).toHaveBeenCalledWith(10)

    await page.getByRole('tab', { name: '看板视图' }).click()
    await expect.element(page.getByText('v2.6.0').last()).toBeVisible()

    await page.getByRole('tab', { name: '日历视图' }).click()
    await expect.poll(() => document.querySelector('[data-date="2026-12-22"]') !== null).toBe(true)
    await expect.element(page.getByText('v2.5.0 发版日')).toBeVisible()
  })

  test('filters Dashboard & VersionView by business line and reassigns via DirectionPicker', async () => {
    await page.viewport(1280, 800)
    const project = makeProject(1, 'railmark-web')
    const v1 = makeVersion(20, 'v2.5.0 · 多线并行')
    const v2 = makeVersion(21, 'v2.6.0 · 增长专项')
    const req1 = makeReq({ id: 101, versionId: 20, key: 'RM-101', title: '统一购物车结算', direction: '核心交易', projects: [makeDelivery(project, 'feat/cart')] })
    const req2 = makeReq({ id: 102, versionId: 20, key: 'RM-102', title: '优惠券自动核销', direction: '用户增长', projects: [makeDelivery(project, 'feat/coupon')] })
    const req3 = makeReq({ id: 103, versionId: 21, key: 'RM-103', title: '裂变邀请活动页', direction: '用户增长', projects: [makeDelivery(project, 'feat/invite')] })
    const workspace: Workspace = {
      versions: [v1, v2],
      requirements: [req1, req2, req3],
      projects: [project],
      lastVersionId: 20,
      projectGrouping: false,
      versionSortMode: 'custom',
    }
    const saveRequirementEdit = vi.fn().mockResolvedValue(101)
    useWorkspace.setState({ data: workspace, saveRequirementEdit })

    await render(
      <div className="space-y-6 p-4">
        <Dashboard
          data={workspace}
          onCreate={vi.fn()}
          onVersion={vi.fn()}
          onDirection={vi.fn()}
          onProjects={vi.fn()}
          onProject={vi.fn()}
        />
        <VersionView
          version={v1}
          requirements={[req1, req2]}
          projects={[project]}
          newRequirementId={0}
          onEdit={vi.fn()}
          onCreate={vi.fn()}
          onOpen={vi.fn()}
          onProject={vi.fn()}
          onGit={vi.fn()}
        />
        <RequirementProperties requirement={req1} version={v1} />
      </div>,
    )

    await page.getByRole('tab', { name: '版本列表' }).click()
    await page.getByRole('region', { name: '版本工作台' }).getByRole('button', { name: /按业务线筛选/ }).click()
    await page.getByRole('option', { name: /核心交易/ }).click()
    expect(document.querySelectorAll('ol[aria-label="版本进度时间线"] > li')).toHaveLength(1)
    await expect.element(page.getByText('统一购物车结算').first()).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'v2.6.0 · 增长专项' })).not.toBeInTheDocument()

    await page.getByRole('button', { name: /修改业务线（当前：核心交易）/ }).click()
    const input = page.getByPlaceholder('搜索或输入新业务线名称…')
    await input.fill('AI 与自动化')
    await userEvent.click(page.getByText('新建并归入「AI 与自动化」'))
    expect(saveRequirementEdit).toHaveBeenCalledWith(101, { direction: 'AI 与自动化', businessLineId: 0 })
  })

  test('pins locally, archives with explicit confirmation and keeps existing links in place', async () => {
    await page.viewport(1280, 800)
    const onClose = vi.fn()
    const plan = vi.fn().mockResolvedValue(undefined)
    const line = { id: 5, name: '核心交易', tone: 'indigo' as const, description: '下单与履约', ownerId: 0, archivedAt: '' }
    const saveRequirementEdit = vi.fn()
    useWorkspace.setState({ plan, saveRequirementEdit, data: {
      versions: [], requirements: [makeReq({ id: 12, versionId: 0, title: '退款', key: 'RM-12', direction: line.name })],
      projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'custom',
      planning: { revision: 8, lines: [line], goals: [], assignments: [], handoffs: [] },
    } })

    await render(
      <DirectionEditorDialog
        open
        editing={{ ...line, pinned: false, total: 1, open: 1, done: 0, versionIds: [], projectIds: [] }}
        existingNames={['核心交易']}
        onClose={onClose}
        onSaved={vi.fn()}
      />,
    )

    const pinSwitch = page.getByRole('switch', { name: '在侧栏与工作台置顶展示' })
    await expect.element(pinSwitch).toBeVisible()
    await pinSwitch.click({ force: true })

    await page.getByRole('button', { name: '归档业务线' }).click()
    await expect.element(page.getByText('保留 1 条需求和历史计划')).toBeVisible()
    expect(plan).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '确认归档' }).click()
    expect(plan).toHaveBeenCalledWith({ kind: 'line', line: { ...line, archivedAt: expect.any(String) } }, 8)
    expect(saveRequirementEdit).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})
