import { useState } from 'react'
import { beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { ProjectMatrix } from '../../components/workspace/project/project-matrix'
import { resetChecks } from '../../lib/git-checks'
import { GitOps, type GitSnapshot } from '../../lib/mygo-git'
import { makeDelivery, makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))

const api = makeProject(1, 'api')
api.directories.push({ ...api.directories[0], id: 11, path: '/repo/backup' })
const web = makeProject(2, 'web')
const idle = makeProject(3, 'idle')
const projects = [api, web, idle]
const versions = [
  makeVersion({ id: 1, name: '版本一', pinned: true }),
  makeVersion({ id: 2, name: '版本二', releaseDate: '', sortOrder: 1 }),
  makeVersion({ id: 3, name: '版本三', health: 'off_track', sortOrder: 2 }),
  makeVersion({ id: 4, name: '版本四', state: 'released' }),
]
const primary = makeDelivery(1, 'api')
const backup = { ...primary, directoryId: 11, path: '/repo/backup', branch: 'feat/backup' }
const requirements = [
  makeReq({ id: 1, title: '处理支付通知', versionId: 1, assignee: '李然', plannedDate: '2026-12-17',
    priority: 'urgent', projects: [primary, backup] }),
  makeReq({ id: 2, title: '添加支付方式', versionId: 1, projects: [{ ...primary, branch: '' }] }),
  makeReq({ id: 3, title: '调整退款步骤', versionId: 3, projects: [primary] }),
  makeReq({ id: 4, title: '上线新控件', versionId: 3, projects: [makeDelivery(2, 'web')], state: 'done' }),
]
const callbacks = { onProject: vi.fn(), onGit: vi.fn(), onEdit: vi.fn(), onRequirement: vi.fn(), onSelect: vi.fn(), onVersion: vi.fn() }
const data = { projects, versions, requirements, project: api, ...callbacks }

function InteractiveMatrix() {
  const [target, setTarget] = useState({ project: api, versionId: 1 })
  const [directoryId, setDirectoryId] = useState(10)
  return <ProjectMatrix {...data} {...target} directoryId={directoryId} onDirectory={setDirectoryId}
    onSelect={(id, versionId) => setTarget({ project: projects.find(p => p.id === id)!, versionId })} />
}

beforeEach(async () => {
  resetChecks()
  await page.viewport(1138, 900)
  vi.spyOn(GitOps, 'inspectGit').mockImplementation(async (_scope, _projectId, directoryId) =>
    ({ directoryId, branch: directoryId === 10 ? 'feat/ui' : 'feat/backup' } as GitSnapshot))
})

it('用方向键跳过未关联项，回车选中并联动版本、项目、需求入口', async () => {
  await render(<InteractiveMatrix />)
  const first = page.getByRole('button', { name: /api · 版本一，已完成 0 条，共 2 条，1 条分支待绑定/ })
  await expect.element(first).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByText('版本四')).not.toBeInTheDocument()
  await expect.element(page.getByText('原定 12/20 · 延期')).toBeVisible()
  const issue = page.getByRole('button', { name: /处理支付通知/ })
  expect(issue.element().textContent).toMatch(/紧急.*待开始.*李然.*12\/17/)
  await issue.click()
  expect(callbacks.onRequirement).toHaveBeenCalledWith(requirements[0])
  await first.click()
  await userEvent.keyboard('{ArrowRight}')
  const later = page.getByRole('button', { name: /api · 版本三/ })
  await expect.element(later).toHaveFocus()
  await expect.element(later).toHaveAttribute('aria-pressed', 'false')
  await userEvent.keyboard('{Enter}')
  await expect.element(later).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByText('调整退款步骤')).toBeVisible()
  await page.getByRole('button', { name: '查看版本看板' }).click()
  expect(callbacks.onVersion).toHaveBeenCalledWith(3)
  await later.click()
  await expect.element(issue).not.toBeInTheDocument()
  await userEvent.keyboard('{ArrowDown}{Enter}')
  await expect.element(page.getByText('当前项目在该版本中没有未完成需求')).toBeVisible()
  await page.getByRole('button', { name: '项目设置' }).click()
  expect(callbacks.onEdit).toHaveBeenCalledWith(web)
  await page.getByRole('button', { name: '查看项目 idle' }).click()
  expect(callbacks.onProject).toHaveBeenCalledWith(idle.id)
})

it('切换目录后只标注对应目录的当前分支，Git 入口带上当前路径', async () => {
  await render(<InteractiveMatrix />)
  const current = page.getByText('当前分支')
  await expect.element(current).toBeVisible()
  expect(current.element().parentElement?.textContent).toContain('feat/ui')
  await page.getByRole('button', { name: /项目目录/ }).click()
  await page.getByRole('option', { name: '/repo/backup' }).click()
  await vi.waitFor(() => expect(current.element().parentElement?.textContent).toContain('feat/backup'))
  await page.getByRole('button', { name: '查看 Git' }).click()
  expect(callbacks.onGit).toHaveBeenCalledWith({ projectId: 1, directoryId: 11, name: 'api', path: '/repo/backup' })
  expect(GitOps.inspectGit).toHaveBeenCalledTimes(2)
})

it('窄屏只在表格内滚动，首列保持可见，选中单元格不藏在首列下方', async () => {
  await page.viewport(390, 844)
  await render(<div style={{ width: 336 }}><ProjectMatrix {...data} versionId={3} /></div>)
  const table = page.getByRole('table').element()
  const frame = table.parentElement!
  const frozen = page.getByRole('button', { name: '查看项目 api' }).element().getBoundingClientRect()
  const current = page.getByRole('button', { name: /api · 版本三/ }).element().getBoundingClientRect()
  expect(frame.scrollLeft).toBeGreaterThan(0)
  expect(frozen.left).toBeGreaterThanOrEqual(frame.getBoundingClientRect().left)
  expect(current.left).toBeGreaterThanOrEqual(frozen.right)
  expect(current.right).toBeLessThanOrEqual(frame.getBoundingClientRect().right)
  expect(frame.parentElement!.scrollWidth).toBeLessThanOrEqual(336)
  await page.getByRole('button', { name: /api · 版本三/ }).click()
  await userEvent.keyboard('{ArrowLeft}')
  const previous = page.getByRole('button', { name: /api · 版本一/ })
  await expect.element(previous).toHaveFocus()
  expect(previous.element().getBoundingClientRect().left).toBeGreaterThanOrEqual(frozen.right)
})

it('无关联时保留项目上下文，所有版本已发布时提供空状态', async () => {
  const screen = await render(<ProjectMatrix {...data} project={idle} />)
  await expect.element(page.getByText('idle 暂未关联进行中版本的需求')).toBeVisible()
  await expect.element(page.getByRole('button', { name: '项目设置' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '查看版本看板' })).not.toBeInTheDocument()
  await screen.rerender(<ProjectMatrix {...data} versions={[versions[3]]} />)
  await expect.element(page.getByText('暂无进行中版本')).toBeVisible()
  await expect.element(page.getByRole('table')).not.toBeInTheDocument()
})
