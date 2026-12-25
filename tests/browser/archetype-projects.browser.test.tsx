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
  makeReq({ id: 1, versionId: 1, title: '支付对账', projects: [makeDelivery(1, 'alpha-api')] }),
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
  onImport = vi.fn(),
  onEdit = vi.fn(),
  onRequirement = vi.fn(),
  onVersion = vi.fn(),
}: {
  onImport?: () => void
  onEdit?: () => void
  onRequirement?: () => void
  onVersion?: (id: number) => void
}) {
  const session = useProjectSession(data)
  return (
    <div className="h-dvh p-3">
      <ProjectLibrary
        data={data}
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
  await expect.element(page.getByRole('complementary', { name: '项目信息' })).toBeVisible()
  await expect.element(page.getByText('feat/api-v2', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '收起左侧列表' }).click()
  await expect.element(page.getByRole('button', { name: '展开左侧列表' })).toBeVisible()
  await page.getByRole('button', { name: '展开左侧列表' }).click()
  await expect.element(page.getByRole('button', { name: '收起左侧列表' })).toBeVisible()
})

it('Island (P3) renders sortable HeroUI Table with live FloatingInspectorTray and matrix tray', async () => {
  setModuleArchetypeOverride('projects', 'island')
  await render(<Harness />)

  const grid = page.getByRole('grid', { name: '本地项目列表' })
  await expect.element(grid).toBeVisible()
  const scrollWrap = grid.element().parentElement!
  expect(scrollWrap.scrollWidth).toBeLessThanOrEqual(scrollWrap.clientWidth)
  await expect.element(page.getByRole('complementary', { name: '项目检视' })).toBeVisible()
  expect(document.querySelector('[data-floating-island-split]')).not.toBeNull()
  expect(document.querySelector('[data-floating-inspector-tray]')).not.toBeNull()

  const nameCol = page.getByRole('columnheader', { name: '项目' })
  await expect.element(nameCol).toHaveAttribute('aria-sort', 'ascending')
  await nameCol.click()
  await expect.element(nameCol).toHaveAttribute('aria-sort', 'descending')

  const verifyCol = page.getByRole('columnheader', { name: '校验' })
  await verifyCol.click()
  await expect.element(verifyCol).toHaveAttribute('aria-sort', 'ascending')

  const inspector = page.getByRole('complementary', { name: '项目检视' })
  await expect.element(grid.getByText('2 项变更')).toBeVisible()
  await expect.element(inspector.getByText('2 项变更')).toBeVisible()
  await page.getByRole('row', { name: /zeta-web/ }).click()
  await expect.element(inspector.getByRole('heading', { name: 'zeta-web' })).toBeVisible()
  await expect.element(inspector.getByText('订单导出')).toBeVisible()

  await page.getByRole('tab', { name: '版本矩阵' }).click()
  await expect.element(page.getByRole('table', { name: '仓库在各进行中版本的需求完成进度' })).toBeVisible()
  expect(document.querySelector('[data-floating-inspector-tray]')).not.toBeNull()
})
