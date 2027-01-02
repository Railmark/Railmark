import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { useProjectSession } from '@/components/workspace/project/use-project-session'
import { ProjectLibrary } from '@/components/workspace/project/project-library'
import { useVersionLists } from '@/components/workspace/version/version-list-state'
import { VersionView } from '@/components/workspace/version/version-view'
import type { Delivery, Project, Requirement, Version } from '@/lib/mygo'
import { resetArchetypeOverrides, setGlobalArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'

function makeProject(id: number, name: string, verifyCommand = 'npm run ci'): Project {
  return {
    id,
    name,
    sortOrder: id,
    defaultGroup: 'frontend',
    defaultBaseBranch: 'main',
    branchPrefix: 'feat/',
    verifyCommand,
    directories: [{ id: id * 10, projectId: id, path: `/tmp/${name}`, remote: 'origin' }],
  }
}

function makeDelivery(project: Project, branch: string, state = 'in_progress'): Delivery {
  return {
    directoryId: project.directories[0].id,
    projectId: project.id,
    projectName: project.name,
    path: project.directories[0].path,
    group: project.defaultGroup,
    state,
    branch,
    baseBranch: project.defaultBaseBranch,
    pushTarget: 'origin',
    conflicts: [],
  }
}

function makeVersion(id: number, name: string, state = 'open'): Version {
  return {
    id,
    name,
    state,
    startDate: '2026-12-01',
    releaseDate: '2026-12-20',
    description: 'Kaneo 三视图与双轨 AI 交付节奏',
    sortOrder: id,
    pinned: false,
    health: 'on_track',
  }
}

function makeReq(partial: Partial<Requirement> & { id: number, versionId: number, key: string, title: string }): Requirement {
  return {
    parentId: 0,
    category: 'business',
    direction: 'frontend',
    state: 'todo',
    priority: 'medium',
    assignee: 'Alice',
    labels: ['UI'],
    sortOrder: partial.id,
    squadId: 0,
    workflowId: 0,
    background: '',
    implementation: '',
    scope: '',
    acceptance: '',
    sourceUrl: '',
    updatedAt: '2026-12-12T10:00:00Z',
    latestLog: '',
    projects: [],
    ...partial,
  }
}

describe('VersionView Direction A alignment and ProjectLibrary', () => {
  beforeEach(() => {
    useVersionLists.setState({ filters: {}, openRows: {} })
    useWorkspace.setState({ data: null, error: '' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('renders 2-row control bar, secondary table list, 4-lane board + Git chip, and FullCalendar', async () => {
    await page.viewport(1280, 800)
    const project = makeProject(1, 'railmark-web')
    const version = makeVersion(101, 'v2.4.0')
    const req1 = makeReq({
      id: 1,
      versionId: 101,
      key: 'RM-1',
      title: '支持双轨 AI 引擎',
      state: 'in_progress',
      priority: 'high',
      projects: [makeDelivery(project, 'feat/ai-dual-track')],
    })
    const req2 = makeReq({
      id: 2,
      versionId: 101,
      key: 'RM-2',
      title: '看板泳道快速建单',
      state: 'done',
      priority: 'medium',
      projects: [makeDelivery(project, 'feat/board-quick-add', 'merged')],
    })
    const onOpen = vi.fn()

    await render(
      <VersionView
        version={version}
        requirements={[req1, req2]}
        projects={[project]}
        newRequirementId={0}
        onEdit={vi.fn()}
        onCreate={vi.fn()}
        onOpen={onOpen}
        onProject={vi.fn()}
        onGit={vi.fn()}
      />,
    )

    await expect.element(page.getByText('1 / 2 已完成')).toBeVisible()
    await expect.element(page.getByText('仅看未合入分支')).toBeVisible()
    expect(document.querySelector('h2')).toBeNull()

    await expect.element(page.getByText('支持双轨 AI 引擎').first()).toBeVisible()
    await expect.element(page.getByRole('button', { name: '修改优先级（当前：高）' }).first()).toHaveTextContent('高')
    await expect.poll(() => document.querySelector('.table-root--secondary') !== null).toBe(true)

    await page.getByRole('tab', { name: '看板视图' }).click()
    await expect.element(page.getByText('railmark-web · feat/ai-dual-track').first()).toBeVisible()
    await expect.element(page.getByText('已合入').first()).toBeVisible()
    for (const lane of ['待开始', '开发中', '待评审', '已完成']) {
      await expect.element(page.getByRole('region', { name: lane })).toBeVisible()
    }

    await page.getByRole('button', { name: '在待开始快速添加需求' }).click()
    const quickInput = page.getByRole('textbox', { name: /需求标题/ })
    await expect.element(quickInput).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(quickInput).not.toBeInTheDocument()

    await page.getByRole('tab', { name: '日历视图' }).click()
    await expect.poll(() => document.querySelector('[data-date="2026-12-20"]') !== null).toBe(true)
    await expect.element(page.getByText('v2.4.0 发版日')).toBeVisible()
    const legendBtn = page.getByRole('button', { name: '图例说明' })
    await expect.element(legendBtn).toBeVisible()
    await legendBtn.hover()
    await expect.element(page.getByText('版本里程碑')).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '日', exact: true })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '周', exact: true })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '月', exact: true })).toBeVisible()

    const calEvent = page.getByText('支持双轨 AI 引擎').last()
    await expect.element(calEvent).toBeVisible()
    await calEvent.click()
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1, key: 'RM-1' }))
  })

  test('project directory, version strip and Git workspace share selection and filters', async ({ onTestFinished }) => {
    resetArchetypeOverrides()
    setGlobalArchetype('studio')
    onTestFinished(() => resetArchetypeOverrides())
    await page.viewport(1280, 800)
    const project1 = makeProject(7, 'railmark-desktop', 'npm run ci')
    const project2 = makeProject(8, 'railmark-docs', '')
    const activeVersion = makeVersion(201, 'v2.4.0', 'open')
    const releasedVersion = makeVersion(200, 'v2.3.0', 'released')
    const requirements = [
      makeReq({ id: 11, versionId: 201, key: 'RM-11', title: '需求一', state: 'done', projects: [makeDelivery(project1, 'feat/1', 'merged')] }),
      makeReq({ id: 12, versionId: 201, key: 'RM-12', title: '需求二', state: 'in_progress', projects: [makeDelivery(project1, 'feat/2')] }),
    ]

    useWorkspace.setState({
      data: {
        versions: [releasedVersion, activeVersion],
        requirements,
        projects: [project1, project2],
        lastVersionId: 201,
        projectGrouping: false,
        versionSortMode: 'custom',
      },
    })

    const onVersion = vi.fn()
    function Projects() {
      const data = useWorkspace(s => s.data)!
      const session = useProjectSession(data)
      return <ProjectLibrary data={data} session={session} onEdit={vi.fn()} onRequirement={vi.fn()} onVersion={onVersion}
        onImport={vi.fn()} importing={false} />
    }
    await render(<Projects />)
    await expect.element(page.getByRole('heading', { name: 'railmark-desktop' })).toBeVisible()
    await expect.element(page.getByText('npm run ci')).toBeVisible()
    await expect.element(page.getByText('v2.4.0').first()).toBeVisible()
    await expect.element(page.getByText('1 / 2')).toBeVisible()
    await expect.element(page.getByText('feat/2')).toBeVisible()
    await expect.element(page.getByRole('tab', { name: '版本矩阵' })).not.toBeInTheDocument()
    const strip = page.getByRole('region', { name: '参与版本与交付进度' })
    await expect.element(strip.getByText('1/2')).toBeVisible()
    await strip.getByRole('button', { name: '查看 v2.4.0 版本看板' }).click()
    expect(onVersion).toHaveBeenCalledWith(201)
    await page.getByRole('option', { name: /railmark-docs/ }).click()
    await expect.element(page.getByRole('heading', { name: 'railmark-docs' })).toBeVisible()
    await page.getByRole('tab', { name: 'Git 工作区' }).click()
    await expect.element(page.getByText('网页端无法读取本机仓库')).toBeVisible()
    await page.getByRole('button', { name: '返回项目目录' }).click()
    await expect.element(page.getByRole('heading', { name: 'railmark-docs' })).toBeVisible()
    await page.getByRole('button', { name: /按项目状态筛选/ }).click()
    await page.getByRole('option', { name: /待配置校验/ }).click()
    await expect.element(page.getByRole('option', { name: /railmark-desktop/ })).not.toBeInTheDocument()
    await expect.element(page.getByRole('option', { name: /railmark-docs/ })).toBeVisible()

    await page.viewport(390, 844)
    const repo = page.getByRole('option', { name: /railmark-docs/ })
    await repo.click()
    await expect.element(page.getByRole('heading', { name: 'railmark-docs' })).toBeVisible()
    await page.getByRole('button', { name: '返回项目列表' }).click()
    await expect.element(repo).toBeVisible()
    await repo.click()
    await expect.element(page.getByRole('heading', { name: 'railmark-docs' })).toBeVisible()
  })
})
