import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dashboard } from '@/components/workspace/dashboard/dashboard'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Workspace } from '@/lib/mygo'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

describe('Dashboard Business -> Version Workbench (browser)', () => {
  beforeEach(async () => {
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('opens the schedule, previews risks and keeps filters across list and business views', async () => {
    const projects = [makeProject(1, 'Railmark'), makeProject(2, 'Bridge')]
    const versions = [
      makeVersion({ id: 201, name: 'v2.3 · 稳定版', state: 'open', releaseDate: '2026-12-18' }),
      makeVersion({ id: 202, name: 'v2.4 · 编排工作台', state: 'open', health: 'at_risk', releaseDate: '2026-12-24' }),
      makeVersion({ id: 203, name: 'v2.2 · 已归档', state: 'released', releaseDate: '2026-12-10' }),
    ]
    const requirements = [
      makeReq({ id: 1, versionId: 202, title: '重构版本时间线', direction: '前端体验', state: 'in_progress', priority: 'high', projects: [makeDelivery(1, 'Railmark')] }),
      makeReq({ id: 2, versionId: 202, title: '同步状态筛选统计', direction: '后端平台', state: 'todo', priority: 'medium' }),
      makeReq({ id: 3, versionId: 202, title: '补全单元测试', direction: '前端体验', state: 'done', priority: 'low' }),
      makeReq({ id: 4, versionId: 201, title: '清理旧版阴影 token', direction: '前端体验', state: 'todo', priority: 'medium' }),
    ]
    const data: Workspace = {
      versions,
      requirements,
      projects,
      lastVersionId: 202,
      projectGrouping: false,
      versionSortMode: 'custom',
    }

    const onCreate = vi.fn()
    const onCreateDirection = vi.fn()
    const onVersion = vi.fn()
    const onRequirement = vi.fn()
    const onProjects = vi.fn()
    const onProject = vi.fn()
    const onTeamSection = vi.fn()

    await page.viewport(1440, 900)
    await render(
      <Dashboard
        data={data}
        onCreate={onCreate}
        onCreateDirection={onCreateDirection}
        onVersion={onVersion}
        onRequirement={onRequirement}
        onProjects={onProjects}
        onProject={onProject}
        onTeamSection={onTeamSection}
      />,
    )

    await expect.element(page.getByRole('tab', { name: '发布排期' })).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByRole('button', { name: '收起风险区' })).toBeVisible()
    await page.getByRole('button', { name: '定位 v2.4 · 编排工作台' }).click()
    const selectedRow = page.getByRole('button', { name: /v2.4 · 编排工作台 · 发布/ })
    await expect.element(selectedRow).toHaveAttribute('aria-pressed', 'true')
    await selectedRow.hover()
    const fixed = selectedRow.element().firstElementChild!
    const other = document.querySelector('button[data-version="201"]')!.firstElementChild!
    await Promise.allSettled(fixed.getAnimations().map(animation => animation.finished))
    expect(getComputedStyle(fixed).backgroundColor).not.toBe(getComputedStyle(other).backgroundColor)
    expect(getComputedStyle(fixed).boxShadow).toBe('none')
    await page.getByRole('tab', { name: '版本列表' }).click()
    await expect.element(page.getByRole('button', { name: '收起风险区' })).toBeVisible()
    await page.getByRole('button', { name: '收起风险区' }).click()
    const timeline = document.querySelector('ol[aria-label="版本进度时间线"]')
    expect(timeline?.querySelectorAll(':scope > li').length).toBe(2)
    await page.getByRole('button', { name: /已发布版本 1/ }).click()
    const ongoing = page.getByRole('button', { name: /进行中版本 2/ })
    await ongoing.click()
    await expect.element(ongoing).toHaveAttribute('aria-expanded', 'false')
    expect(document.getElementById('dashboard-ongoing')?.hasAttribute('inert')).toBe(true)
    await expect.element(page.getByRole('button', { name: 'v2.2 · 已归档' })).toBeVisible()
    await ongoing.click()

    const previewToggle = page.getByRole('button', { name: '收起 v2.4 · 编排工作台 需求预览' })
    await expect.element(previewToggle).toHaveAttribute('aria-expanded', 'true')
    const previewEl = document.getElementById('version-preview-202')
    expect(previewEl?.hasAttribute('inert')).toBe(false)

    await previewToggle.click()
    expect(previewEl?.hasAttribute('inert')).toBe(true)

    await page.getByRole('button', { name: '展开 v2.4 · 编排工作台 需求预览' }).click()
    await page.getByRole('button', { name: /重构版本时间线/ }).click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('button', { name: '打开需求详情' }).click()
    await vi.waitFor(() => expect(onRequirement).toHaveBeenCalledWith(expect.objectContaining({ id: 1 })))

    await page.getByRole('button', { name: /按版本健康筛选/ }).click()
    await page.getByRole('option', { name: /需关注/ }).click()
    expect(timeline?.querySelectorAll(':scope > li').length).toBe(1)
    await page.getByRole('tab', { name: '业务看板' }).click()
    await expect.element(page.getByRole('button', { name: '展开风险区' })).toBeVisible()
    await expect.element(page.getByText(/2 条业务线 · 1 个版本 · 3 项需求/)).toBeVisible()
    await page.getByRole('tab', { name: '版本列表' }).click()
    await page.getByRole('button', { name: /按版本健康筛选/ }).click()
    await page.getByRole('option', { name: /全部状态/ }).click()
    expect(document.querySelectorAll('ol[aria-label="版本进度时间线"] > li')).toHaveLength(2)
    await page.getByRole('button', { name: 'v2.4 · 编排工作台' }).first().click()
    expect(onVersion).toHaveBeenCalledWith(202)

    await page.getByRole('button', { name: /Railmark.*版本/ }).click()
    expect(onProject).toHaveBeenCalledWith(1)

    await page.getByRole('button', { name: /标准研发三段流/ }).click()
    expect(onTeamSection).toHaveBeenCalledWith('team-workflow')

    await page.getByRole('button', { name: '新建业务线' }).click()
    expect(onCreateDirection).toHaveBeenCalled()
  })

  it('aligns business cards across uneven lanes and previews only the selected business', async () => {
    await page.viewport(1440, 900)
    const data: Workspace = {
      versions: [makeVersion({ id: 1, name: '第一期' }), makeVersion({ id: 2, name: '第二期', sortOrder: 1 })],
      requirements: ['前端', '前端', '前端', '后端', '前端', '后端'].map((direction, i) =>
        makeReq({ id: i + 1, versionId: i < 4 ? 1 : 2, title: '需求' + i, direction, state: i === 5 ? 'done' : 'todo' })),
      projects: [], lastVersionId: 1, projectGrouping: false, versionSortMode: 'custom',
    }
    await render(<Dashboard data={data} onCreate={vi.fn()} onProject={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} />)
    await page.getByRole('tab', { name: '业务看板' }).click()
    const cards = (id: number) => [...document.querySelectorAll(`article:has([data-version="${id}"])`)]
      .map(el => el.getBoundingClientRect())
    const [left, right] = cards(2)
    expect(left.top).toBe(right.top)
    expect(left.height).toBe(right.height)
    expect(left.top - cards(1)[0].bottom).toBeGreaterThanOrEqual(8)
    await page.getByRole('button', { name: '筛选业务线 前端' }).click()
    await page.getByRole('tab', { name: '版本列表' }).click()
    await page.getByRole('button', { name: /查看全部 3 项需求/ }).click()
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByText('前端', { exact: true })).toBeVisible()
    await expect.element(dialog.getByText('全部业务')).not.toBeInTheDocument()
  })

  it('renders Empty State A when workspace has zero versions and projects', async () => {
    const data: Workspace = {
      versions: [],
      requirements: [],
      projects: [],
      lastVersionId: 0,
      projectGrouping: false,
      versionSortMode: 'custom',
    }
    const onCreate = vi.fn()
    const onPickProject = vi.fn()
    const onCreateRequirement = vi.fn()
    await render(
      <Dashboard
        data={data}
        onCreate={onCreate}
        onVersion={vi.fn()}
        onProjects={vi.fn()}
        onProject={vi.fn()}
        onPickProject={onPickProject}
        onCreateRequirement={onCreateRequirement}
      />,
    )

    await expect.element(page.getByRole('heading', { name: '90 秒跑通首单' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '导入本地 Git 仓库' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '载入示例项目体验' })).toBeVisible()
    expect(document.querySelector('[aria-label="需关注的版本"]')).toBeNull()
    expect(document.querySelectorAll('button').length).toBeGreaterThanOrEqual(3)
    await expect.element(page.getByRole('button', { name: '新建版本', exact: true })).not.toBeInTheDocument()
    await page.getByRole('button', { name: '导入本地 Git 仓库' }).click()
    expect(onPickProject).toHaveBeenCalledTimes(1)
    await page.getByRole('button', { name: '去写需求' }).click()
    expect(onCreateRequirement).toHaveBeenCalledTimes(1)
    await page.getByRole('button', { name: '暂不引导' }).click()
    await expect.element(page.getByRole('heading', { name: '还没有迭代版本' })).toBeVisible()
    await page.getByRole('button', { name: '新建首个版本' }).click()
    expect(onCreate).toHaveBeenCalledTimes(1)
  })

  it('orders pinned versions first to match sidebar version order', async () => {
    const versions = [
      makeVersion({ id: 301, name: 'v2.1 · 置顶版本', state: 'open', pinned: true, sortOrder: 3 }),
      makeVersion({ id: 302, name: 'v2.2 · 普通版本', state: 'open', pinned: false, sortOrder: 1 }),
      makeVersion({ id: 303, name: 'v2.0 · 已发布', state: 'released', pinned: false, sortOrder: 2 }),
    ]
    const data: Workspace = {
      versions,
      requirements: [],
      projects: [],
      lastVersionId: 301,
      projectGrouping: false,
      versionSortMode: 'custom',
    }
    await render(
      <Dashboard
        data={data}
        onCreate={vi.fn()}
        onVersion={vi.fn()}
        onProjects={vi.fn()}
        onProject={vi.fn()}
      />,
    )
    await page.getByRole('tab', { name: '版本列表' }).click()
    await page.getByRole('button', { name: /已发布版本 1/ }).click()
    const titles = [...document.querySelectorAll('ol > li button[data-version]')]
      .map(el => el.getAttribute('aria-label'))
    expect(titles).toEqual(['v2.1 · 置顶版本', 'v2.2 · 普通版本', 'v2.0 · 已发布'])
  })

  it('restores the last view in the same scope without leaking it to a different workspace', async () => {
    const data: Workspace = {
      versions: [makeVersion({ id: 501, name: '本期' })], requirements: [], projects: [],
      lastVersionId: 501, projectGrouping: false, versionSortMode: 'custom',
    }
    const props = { data, onCreate: vi.fn(), onVersion: vi.fn(), onProject: vi.fn(), onProjects: vi.fn() }
    const first = await render(<Dashboard {...props} />)
    await page.getByRole('tab', { name: '版本列表' }).click()
    await first.unmount()
    const second = await render(<Dashboard {...props} />)
    await expect.element(page.getByRole('tab', { name: '版本列表' })).toHaveAttribute('aria-selected', 'true')
    const { activeTeamId } = useTeamStore.getState()
    try {
      useTeamStore.setState({ activeTeamId: activeTeamId + 1 })
      await expect.element(page.getByRole('tab', { name: '发布排期' })).toHaveAttribute('aria-selected', 'true')
    } finally {
      await second.unmount()
      useTeamStore.setState({ activeTeamId })
    }
  })

  it('keeps risk cards collapsed on entry to mobile and restores the trigger after preview', async () => {
    await page.viewport(390, 844)
    const data: Workspace = {
      versions: [makeVersion({ id: 502, name: '移动支付', health: 'off_track', releaseDate: '' })],
      requirements: [makeReq({ id: 100, versionId: 502, title: '核对退款回调', assignee: '小林' })],
      projects: [], lastVersionId: 502, projectGrouping: false, versionSortMode: 'custom',
    }
    await render(<Dashboard data={data} onCreate={vi.fn()} onVersion={vi.fn()} onProject={vi.fn()} onProjects={vi.fn()} />)
    await page.getByRole('button', { name: '展开风险区' }).click()
    const ticket = page.getByRole('region', { name: '需关注的版本' }).getByRole('button', { name: /核对退款回调/ })
    await ticket.click()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(ticket).toHaveFocus()
    await page.getByRole('button', { name: '定位 移动支付' }).click()
    await expect.element(page.getByRole('button', { name: /移动支付 · 未排期/ })).toHaveFocus()
    await expect.element(page.getByRole('button', { name: '收起风险区' })).toBeVisible()
    await expect.element(page.getByRole('region', { name: '排期选中版本' }).getByText('小林')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
})
