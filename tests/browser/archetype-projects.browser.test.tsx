import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectLibrary } from '@/components/workspace/project/project-library'
import { useProjectSession } from '@/components/workspace/project/use-project-session'
import { resetChecks } from '@/lib/git-checks'
import type { Workspace } from '@/lib/mygo'
import { GitOps, type GitSnapshot } from '@/lib/mygo-git'
import { resetArchetypeOverrides, setGlobalArchetype, setModuleArchetypeOverride } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('@/lib/cloud/runtime', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/cloud/runtime')>(),
  isDesktopRuntime: () => true,
}))

const api = {
  ...makeProject(1, 'alpha-api'),
  defaultGroup: 'backend',
  verifyCommand: 'go test ./...',
  directories: [{ id: 10, projectId: 1, remote: 'origin', path: '/Users/demo/Library/Application Support/Railmark-Mock-W1tYQM/dispatch-service' }],
}
const web = { ...makeProject(2, 'zeta-web'), defaultGroup: 'frontend', verifyCommand: '' }
const versions = [
  makeVersion({ id: 1, name: 'v2.4' }),
  makeVersion({ id: 2, name: 'v2.5', sortOrder: 1 }),
]
const requirements = [
  makeReq({ id: 1, versionId: 1, title: '支付对账', projects: [{ ...makeDelivery(1, 'alpha-api'), branch: '' }] }),
  makeReq({ id: 2, versionId: 1, title: '订单导出', projects: [makeDelivery(2, 'zeta-web')] }),
  makeReq({ id: 3, versionId: 2, title: '风控规则', projects: [makeDelivery(1, 'alpha-api')], state: 'done' }),
]
const data: Workspace = {
  projects: [api, web],
  versions,
  requirements,
  lastVersionId: 1,
  projectGrouping: false,
  versionSortMode: 'custom',
}

function Harness({
  workspace = data,
  onImport = vi.fn(),
  onEdit = vi.fn(),
  onRequirement = vi.fn(),
  onVersion = vi.fn(),
}: {
  workspace?: Workspace
  onImport?: () => void
  onEdit?: () => void
  onRequirement?: () => void
  onVersion?: (id: number) => void
}) {
  const session = useProjectSession(workspace)
  return (
    <div className="h-dvh p-3">
      <ProjectLibrary
        data={workspace}
        session={session}
        onImport={onImport}
        importing={false}
        onEdit={onEdit}
        onRequirement={onRequirement}
        onVersion={onVersion}
      />
    </div>
  )
}

beforeEach(async () => {
  localStorage.clear()
  resetArchetypeOverrides()
  setGlobalArchetype('studio')
  resetChecks()
  useWorkspace.setState({ data })
  await page.viewport(1440, 900)
  vi.spyOn(GitOps, 'inspectGit').mockImplementation(async (_scope, _projectId, directoryId) => ({
    directoryId,
    branch: directoryId === 10 ? 'feat/api-v2' : 'main',
    staged: 0,
    unstaged: directoryId === 10 ? 2 : 0,
    untracked: 0,
    conflicted: 0,
    issue: '',
  } as GitSnapshot))
})

afterEach(() => {
  localStorage.clear()
  resetArchetypeOverrides()
  setGlobalArchetype('studio')
  resetChecks()
  vi.restoreAllMocks()
})

it('Studio (P1) uses seamless split with collapsible left directory and right companion island', async () => {
  await render(<Harness />)
  await expect.element(page.getByRole('heading', { name: 'alpha-api', exact: true })).toBeVisible()
  expect(document.querySelector('[data-seamless="true"]')).not.toBeNull()
  await expect.element(page.getByRole('tab', { name: '项目目录' })).toBeVisible()
  await expect.element(page.getByRole('tab', { name: 'Git 工作区' })).toBeVisible()
  await expect.element(page.getByRole('tab', { name: '版本矩阵' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('complementary', { name: '项目信息' })).toBeVisible()
  await expect.element(page.getByText('feat/api-v2', { exact: true }).first()).toBeVisible()
  await expect.element(page.getByText('2 项变更').first()).toBeVisible()
  await expect.element(page.getByRole('region', { name: '参与版本与交付进度' })).toBeVisible()

  const handle = page.getByRole('separator', { name: '调整列表与详情宽度' }).element()
  const nav = page.getByRole('complementary', { name: '项目导航' }).element()
  expect(handle.clientHeight).toBeGreaterThan(nav.clientHeight)
  const handleRect = handle.getBoundingClientRect()
  const pillRect = handle.firstElementChild!.getBoundingClientRect()
  expect(Math.abs((pillRect.top + pillRect.bottom) / 2 - (handleRect.top + handleRect.bottom) / 2)).toBeLessThanOrEqual(2)
  const search = page.getByRole('textbox', { name: '搜索项目' })
  const filter = page.getByRole('button', { name: /按项目状态筛选/ })
  const pane = nav.closest('[data-list-pane]')!
  expect(pane.contains(search.element())).toBe(true)
  expect(pane.contains(filter.element())).toBe(true)
  expect(filter.element().getBoundingClientRect().width).toBeLessThanOrEqual(30)
  expect(filter.element().querySelector('.select__indicator')!.getBoundingClientRect().width).toBe(0)
  await expect.element(page.getByRole('heading', { name: '全部项目' })).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/review/project-dir-studio.png' })
  await search.fill('alpha')
  await filter.click()
  await page.getByRole('option', { name: /待绑定分支/ }).click()
  await expect.element(search).toHaveValue('alpha')
  await expect.element(page.getByRole('option', { name: /zeta-web/ })).not.toBeInTheDocument()

  await page.getByRole('button', { name: '收起左侧列表' }).click()
  await expect.element(page.getByRole('button', { name: '展开左侧列表' })).toBeVisible()
  await page.getByRole('button', { name: '展开左侧列表' }).click()
  await expect.element(page.getByRole('button', { name: '收起左侧列表' })).toBeVisible()
  await expect.element(search).toHaveValue('alpha')
})

it('栏内搜索与分组项目左边缘对齐，零匹配保留输入焦点，窄屏可恢复', async () => {
  await page.viewport(1174, 904)
  const parent = '/Users/demo/Library/Application Support/Railmark-Mock-W1tYQM'
  const projects = ['merchant-web', 'settlement-api', 'dispatch-service', 'merchant-api', 'railmark-risk'].map((name, i) => ({
    ...makeProject(i + 1, name), verifyCommand: '',
    directories: [{ id: 10 + i, projectId: i + 1, remote: 'origin', path: parent + '/' + name }],
  }))
  await render(<Harness workspace={{ ...data, projects, projectGrouping: true }} />)
  const search = page.getByRole('textbox', { name: '搜索项目' })
  const first = page.getByRole('option', { name: /merchant-web/ })
  await expect.element(first).toBeVisible()
  const pane = first.element().closest('[data-list-pane]')!
  const left = () => pane.getBoundingClientRect().left
  const field = search.element().closest('label')!.parentElement!
  await expect.poll(() => Math.round(field.getBoundingClientRect().left - left())).toBe(10)
  expect(Math.round(first.element().getBoundingClientRect().left - left())).toBe(10)
  const summary = pane.querySelector('summary')!
  const folder = page.getByText('Railmark-Mock-W1tYQM', { exact: true })
  expect(summary.title).toBe('')
  await expect.element(page.getByRole('button', { name: '按目录分组' })).toBeVisible()
  const gap = () => first.element().getBoundingClientRect().top - summary.getBoundingClientRect().bottom
  expect(gap()).toBe(4)
  await folder.hover()
  expect(summary.matches(':hover')).toBe(true)
  await expect.element(page.getByRole('tooltip')).toHaveTextContent(parent)
  await expect.element(first).toHaveAttribute('data-current', 'true')
  expect(gap()).toBe(4)
  await page.screenshot({ path: '../../.vitest/review/project-dir-search.png' })
  await folder.click()
  expect(summary.closest('details')?.open).toBe(false)
  expect(getComputedStyle(summary).marginBlockEnd).toBe('0px')
  await folder.click()
  await expect.element(first).toBeVisible()
  expect(gap()).toBe(4)
  await search.fill('no-result')
  await expect.element(page.getByText('没有匹配的项目')).toBeVisible()
  await expect.element(search).toHaveFocus()
  await search.fill('merchant')
  await expect.element(first).toBeVisible()
  await expect.element(search).toHaveFocus()
  await page.viewport(390, 844)
  await search.fill('no-result')
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect.element(search).toHaveValue('')
  await expect.element(first).toBeVisible()
  await first.click()
  await page.getByRole('button', { name: '返回项目列表' }).click()
  await expect.element(search).toBeVisible()
})

it('Unified 03A embeds ProjectVersionStrip filtering, board jump, and ignores legacy island override', async () => {
  setModuleArchetypeOverride('projects', 'island')
  const onVersion = vi.fn()
  await render(<Harness workspace={{ ...data, projects: [api, web] }} onVersion={onVersion} />)

  expect(document.querySelector('[data-seamless="true"]')).not.toBeNull()
  expect(document.querySelector('[data-floating-island-split]')).toBeNull()
  await expect.element(page.getByRole('tab', { name: '版本矩阵' })).not.toBeInTheDocument()

  const strip = page.getByRole('region', { name: '参与版本与交付进度' })
  await expect.element(strip).toBeVisible()
  await expect.element(strip.getByText('1 条未绑分支')).toBeVisible()

  const v24Card = strip.getByRole('button', { name: /v2\.4/ }).first()
  await v24Card.click()
  await expect.element(v24Card).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByRole('button', { name: /支付对账/ })).toBeVisible()

  await strip.getByRole('button', { name: '查看 v2.4 版本看板' }).click()
  expect(onVersion).toHaveBeenCalledWith(1)

  await strip.getByRole('button', { name: /全部版本/ }).click()
  await expect.element(strip.getByRole('button', { name: /全部版本/ })).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('option', { name: /zeta-web/ }).click()
  await expect.element(page.getByRole('heading', { name: 'zeta-web', exact: true })).toBeVisible()
  await expect.element(page.getByText('订单导出')).toBeVisible()
})
