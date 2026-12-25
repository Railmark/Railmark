import { beforeEach, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { StaffingPanel } from '@/components/workspace/team/staffing-panel'
import { TeamMembersPage } from '@/components/workspace/team/team-members-panel'
import { TeamSquadsPage } from '@/components/workspace/team/team-squads-panel'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

beforeEach(async () => {
  await page.viewport(1280, 850)
  await useTeamStore.getState().bootstrap()
  await useWorkspace.getState().reload()
})

it('does not offer departed members when composing a squad', async () => {
  await useTeamStore.getState().addPlaceholderMember('小林')
  const id = useTeamStore.getState().actors.find(a => a.displayName === '小林')!.id
  const directory = await render(<TeamMembersPage />)
  await page.getByRole('button', { name: /查看 小林/ }).click()
  await page.getByRole('button', { name: /移除 小林/ }).click()
  await page.getByRole('button', { name: '确认移除' }).click()
  await expect.poll(() => useTeamStore.getState().actors.find(a => a.id === id)?.enabled).toBe(false)
  await directory.unmount()
  await render(<TeamSquadsPage onOpenWorkflow={vi.fn()} />)
  await expect.element(page.getByText(/1 个小团队 · 1 位成员/), { timeout: 1500 }).toBeVisible()
  await page.getByRole('button', { name: '新建小团队' }).click()
  await page.getByText('选择或搜索成员…').click()
  await expect.element(page.getByRole('listbox').getByText('小林')).not.toBeInTheDocument()
})

async function shot(name: string) {
  await document.fonts.ready
  for (const width of [1280, 390]) {
    await page.viewport(width, 850)
    await Promise.race([
      Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations === 1)
        .map(a => a.finished.catch(() => undefined))),
      new Promise(resolve => window.setTimeout(resolve, 450)),
    ])
    await page.screenshot({ path: '../../.vitest/review/' + name + '-' + width + '.png' })
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
  }
}

it('persists the same allocation in the personal and version views across a Web reload', async () => {
  const { addPlaceholderMember, squads } = useTeamStore.getState()
  await addPlaceholderMember('小林')
  await addPlaceholderMember('小林', '', [squads[0].id])
  const people = useTeamStore.getState().actors.filter(a => a.displayName === '小林')
  const [first, second] = people
  const ids: number[] = []
  for (const name of ['V1', 'V2']) ids.push(await WorkspaceAdapter.saveVersion({
    id: 0, name, state: 'open', startDate: '2027-01-01', releaseDate: '2027-01-31',
    health: 'on_track', description: '', sortOrder: 0, pinned: false,
  }))
  await useWorkspace.getState().reload()
  const store = useWorkspace.getState()
  await store.plan({
    kind: 'assign', confirmOverload: true,
    save: [
      { id: 0, revision: 0, versionId: ids[0], actorId: first.id, role: '测试', squadId: 0,
        startDate: '', endDate: '', percent: 0 },
      { id: 0, revision: 0, versionId: ids[0], actorId: second.id, role: '研发', squadId: squads[0].id,
        startDate: '2027-01-04', endDate: '2027-01-15', percent: 60 },
      { id: 0, revision: 0, versionId: ids[1], actorId: second.id, role: '产品', squadId: 0,
        startDate: '2027-01-11', endDate: '2027-01-22', percent: 50 },
    ], remove: [],
  }, store.data!.planning!.revision)
  const entry = await render(<div className="p-4 text-sm"><StaffingPanel versionId={ids[0]} /></div>)
  await page.getByRole('button', { name: /110%/ }).click()
  await shot('version-staff')
  await page.getByRole('button', { name: '从小队带入' }).click()
  await page.getByRole('dialog').getByText('核心交付小队').click()
  await shot('staff-import')
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  await entry.unmount()
  await render(<div className="p-4 text-sm"><TeamMembersPage /></div>)
  await shot('member-directory')
  await page.getByRole('button', { name: '人员与版本' }).click()
  await page.getByRole('button', { name: new RegExp('#' + second.id + '.*V1') }).click()
  await shot('staff-matrix')
  await page.getByRole('button', { name: '成员目录' }).click()
  await page.getByRole('button', { name: new RegExp('查看 小林 · #' + second.id) }).click()
  await shot('personal-staff')
  await page.getByRole('button', { name: /编辑.*50%/ }).click()
  await shot('staff-editor')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabelText('投入 (%)').fill('40')
  await dialog.getByRole('button', { name: '保存安排' }).click()
  await expect.element(dialog).not.toBeInTheDocument()
  await store.reload()
  await expect.element(page.getByRole('button', { name: /编辑.*40%/ })).toBeVisible()
  await expect.element(page.getByText(/110%/)).not.toBeInTheDocument()
  const assignments = (await WorkspaceAdapter.loadWorkspace()).planning!.assignments
  expect(assignments).toHaveLength(3)
  expect(assignments.find(a => a.actorId === first.id)?.percent).toBe(0)
  expect(assignments.filter(a => a.actorId === second.id).map(a => a.percent).sort()).toEqual([40, 60])
  await page.getByRole('button', { name: '成员目录' }).click()
  await page.getByRole('button', { name: new RegExp('查看 小林 · #' + second.id) }).click()
  await page.getByRole('button', { name: /移除 小林/ }).last().click()
  await shot('staff-departure')
  await userEvent.keyboard('{Escape}')
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.assignments).toEqual(assignments)
}, 30000)

it('retains a stale draft, shows the new committed value, and only reapplies it after review', async () => {
  const actorId = useTeamStore.getState().actors.find(a => a.kind === 'human')!.id
  const versionId = await WorkspaceAdapter.saveVersion({
    id: 0, name: 'V1', state: 'open', startDate: '', releaseDate: '', health: 'on_track', description: '', sortOrder: 0, pinned: false,
  })
  const state = await WorkspaceAdapter.loadWorkspace()
  const first = await WorkspaceAdapter.plan({ kind: 'assign', remove: [], save: [{
    id: 0, actorId, versionId, revision: 0, role: '研发', startDate: '2027-01-04', endDate: '2027-01-15', squadId: 0, percent: 60,
  }] }, state.planning!.revision)
  await useWorkspace.getState().reload()
  await render(<StaffingPanel versionId={versionId} />)
  await page.getByRole('button', { name: /编辑.*60%/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabelText('投入 (%)').fill('45')
  await WorkspaceAdapter.plan({ kind: 'assign', remove: [], save: [
    { ...first.planning!.assignments[0], percent: 80 },
  ] }, first.planning!.revision)
  await dialog.getByRole('button', { name: '保存安排' }).click()
  await expect.element(dialog.getByText(/修订冲突/)).toBeVisible()
  await dialog.getByRole('button', { name: '读取最新规划' }).click()
  await expect.element(dialog.getByText(/最新安排.*80%/)).toBeVisible()
  await expect.element(dialog.getByLabelText('投入 (%)')).toHaveValue(45)
  await expect.element(dialog.getByRole('button', { name: '保存安排' })).toBeDisabled()
  await dialog.getByRole('button', { name: '核对并重新预览' }).click()
  await dialog.getByRole('button', { name: '保存安排' }).click()
  await expect.element(dialog).not.toBeInTheDocument()
  expect((await WorkspaceAdapter.loadWorkspace()).planning!.assignments[0].percent).toBe(45)
})

it('renders a 100-person, 20-version matrix from the current 1,000-issue workspace without more reads', async () => {
  const source = useTeamStore.getState().actors.find(a => a.kind === 'human')!
  const people = Array.from({ length: 100 }, (_, i) => ({ ...source, displayName: '成员' + (i + 1), id: i + 1 }))
  useTeamStore.setState({ actors: people })
  const versions = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1, name: 'V' + (i + 1), state: 'open', startDate: '', releaseDate: '', health: 'on_track',
    description: '', sortOrder: i, pinned: false,
  }))
  const requirements = Array.from({ length: 1000 }, (_, i) => ({
    id: i + 1, parentId: 0, versionId: Math.floor(i / 100) + 1, state: 'todo', title: '测试需求', key: 'RM-' + (i + 1),
    assigneeActorId: (i % 100) + 1, assignee: '成员' + ((i % 100) + 1), priority: 'none', category: 'business',
    direction: '', squadId: 0, workflowId: 0, labels: [], sortOrder: i, background: '', implementation: '', scope: '',
    acceptance: '', sourceUrl: '', projects: [], updatedAt: '', latestLog: '',
  }))
  const assignments = people.map(a => ({
    id: a.id, actorId: a.id, versionId: 1, revision: 1, squadId: 0, role: '研发',
    startDate: '2027-01-04', endDate: '2027-01-15', percent: 60,
  }))
  useWorkspace.setState({ data: {
    ...useWorkspace.getState().data!, versions, requirements,
    planning: { revision: 1, assignments, lines: [], goals: [], handoffs: [] },
  } })
  const read = vi.spyOn(WorkspaceAdapter, 'loadWorkspace')
  const write = vi.spyOn(WorkspaceAdapter, 'plan')
  const t = performance.now()
  await render(<StaffingPanel />)
  const elapsed = performance.now() - t
  await expect.element(page.getByRole('button', { name: /#20.*V20/ })).toBeInTheDocument()
  await page.getByRole('searchbox', { name: '搜索人员投入' }).fill('成员100')
  await page.getByRole('button', { name: /#100.*V1 · 查看安排/ }).click()
  await expect.element(page.getByRole('button', { name: /1 主项 · 0 子项/ })).toBeVisible()
  expect(read).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  console.info('人员表首批 20 人 × 20 版渲染耗时（毫秒）', Math.round(elapsed), '筛选末位成员并展开（含操作）', Math.round(performance.now() - t - elapsed))
})
