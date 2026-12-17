import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dashboard } from '../../components/workspace/dashboard/dashboard'
import { useTeamStore } from '../../lib/cloud/team-store'
import type { Delivery, Project, Requirement, Version, Workspace } from '../../lib/mygo'

function makeProject(id: number, name: string): Project {
  return {
    id,
    name,
    sortOrder: id,
    defaultGroup: 'frontend',
    defaultBaseBranch: 'main',
    branchPrefix: 'feat/',
    verifyCommand: '',
    directories: [{ id: id * 10, projectId: id, path: `/repo/${name}`, remote: 'origin' }],
  }
}

function makeDelivery(projectId: number, projectName: string): Delivery {
  return {
    directoryId: projectId * 10,
    projectId,
    projectName,
    path: `/repo/${projectName}`,
    group: 'frontend',
    state: 'in_progress',
    branch: 'feat/ui',
    baseBranch: 'main',
    pushTarget: 'origin/feat/ui',
    conflicts: [],
  }
}

function makeVersion(partial: Partial<Version> & { id: number, name: string }): Version {
  return {
    state: 'open',
    startDate: '',
    releaseDate: '2026-12-20',
    description: '',
    sortOrder: 0,
    pinned: false,
    health: 'on_track',
    ...partial,
  }
}

function makeReq(partial: Partial<Requirement> & { id: number, versionId: number, title: string }): Requirement {
  return {
    key: `RM-${partial.id}`,
    parentId: 0,
    category: 'business',
    direction: 'up',
    state: 'todo',
    priority: 'medium',
    assignee: '',
    labels: [],
    sortOrder: partial.id,
    squadId: 0,
    workflowId: 0,
    background: '',
    implementation: '',
    scope: '',
    acceptance: '',
    sourceUrl: '',
    updatedAt: '',
    latestLog: '',
    projects: [],
    ...partial,
  }
}

describe('Dashboard Business -> Version Workbench (browser)', () => {
  beforeEach(async () => {
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('renders 3-column workbench, switches timeline/grouped modes, filters health, and dispatches rail actions', async () => {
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

    await expect.element(page.getByText('业务线目录')).toBeVisible()
    await expect.element(page.getByText('版本健康概览')).toBeVisible()
    await expect.element(page.getByText('近期发布与风险摘要')).toBeVisible()

    const timeline = document.querySelector('ol[aria-label="版本进度时间线"]')
    expect(timeline?.querySelectorAll(':scope > li').length).toBe(3)

    const previewToggle = page.getByRole('button', { name: '收起 v2.4 · 编排工作台 需求预览' })
    await expect.element(previewToggle).toHaveAttribute('aria-expanded', 'true')
    const previewEl = document.getElementById('version-preview-202')
    expect(previewEl?.hasAttribute('inert')).toBe(false)

    await previewToggle.click()
    expect(previewEl?.hasAttribute('inert')).toBe(true)

    await page.getByRole('button', { name: '展开 v2.4 · 编排工作台 需求预览' }).click()
    await page.getByRole('button', { name: /重构版本时间线/ }).click()
    expect(onRequirement).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))

    const healthList = page.getByRole('listbox', { name: '按版本健康筛选' })
    await healthList.getByRole('option', { name: /需关注风险/ }).click()
    expect(timeline?.querySelectorAll(':scope > li').length).toBe(1)

    await healthList.getByRole('option', { name: /需关注风险/ }).click()
    expect(timeline?.querySelectorAll(':scope > li').length).toBe(3)

    await page.getByRole('tab', { name: '按业务分组' }).click()
    await expect.element(page.getByText(/按业务分组交付/)).toBeVisible()
    await page.getByRole('tab', { name: '按版本时间线' }).click()

    await page.getByRole('button', { name: 'v2.4 · 编排工作台' }).first().click()
    expect(onVersion).toHaveBeenCalledWith(202)

    await page.getByRole('option', { name: /Railmark/ }).click()
    expect(onProject).toHaveBeenCalledWith(1)

    await page.getByRole('button', { name: /标准研发三段流/ }).click()
    expect(onTeamSection).toHaveBeenCalledWith('team-workflow')

    await page.getByRole('button', { name: '新建业务线' }).click()
    expect(onCreateDirection).toHaveBeenCalled()
  })

  it('renders clean empty states across all 3 columns when workspace has zero versions and projects', async () => {
    const data: Workspace = {
      versions: [],
      requirements: [],
      projects: [],
      lastVersionId: 0,
      projectGrouping: false,
      versionSortMode: 'custom',
    }
    const onCreate = vi.fn()
    await render(
      <Dashboard
        data={data}
        onCreate={onCreate}
        onVersion={vi.fn()}
        onProjects={vi.fn()}
        onProject={vi.fn()}
      />,
    )

    const guide = document.querySelector('ol[aria-label="版本启航时间线"]')
    expect(guide?.querySelectorAll(':scope > li').length).toBe(2)
    await expect.element(page.getByText('暂未建立业务线')).toBeVisible()
    await expect.element(page.getByText('暂无本地项目')).toBeVisible()
    await expect.element(page.getByText('当前无风险预警或历史归档版本。')).toBeVisible()
    await page.getByRole('button', { name: '新建版本' }).last().click()
    expect(onCreate).toHaveBeenCalled()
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
    const titles = [...document.querySelectorAll('ol[aria-label="版本进度时间线"] > li button[class*="timelineTitleBtn"]')]
      .map(el => el.textContent?.trim())
    expect(titles).toEqual(['v2.1 · 置顶版本', 'v2.2 · 普通版本', 'v2.0 · 已发布'])
  })
})
