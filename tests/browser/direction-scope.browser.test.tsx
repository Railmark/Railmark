import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '../../components/ui/sidebar-provider'
import { SidebarDirections } from '../../components/workspace/sidebar/sidebar-directions'
import { DirectionEditorDialog } from '../../components/workspace/direction/direction-editor-dialog'
import { ScopePanel } from '../../components/workspace/direction/scope-panel'
import { DirectionView } from '../../components/workspace/direction/direction-view'
import { useBusinessLines } from '../../lib/business-lines'
import { useTeamStore } from '../../lib/cloud/team-store'
import type { Requirement, Workspace } from '../../lib/mygo'
import type { Line } from '../../lib/planning/types'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useWorkspace } from '../../lib/workspace-store'

const line: Line = { id: 1, name: '支付', tone: 'indigo', ownerId: 44, description: '结算与退款', archivedAt: '' }
const planned: Workspace = {
  versions: [], requirements: [], projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'custom',
  planning: { revision: 7, lines: [line], goals: [], handoffs: [], assignments: [] },
}
const plan = vi.fn()

beforeEach(async () => {
  await page.viewport(1280, 800)
  useTeamStore.setState({
    activeTeamId: 1, teams: [{ id: 1, source: 'local', role: 'owner', name: '测试团队', issuePrefix: 'QA' }],
    actors: [{ id: 44, teamId: 1, displayName: '小林', kind: 'human', enabled: true }],
  })
  useWorkspace.setState({ data: structuredClone(planned), plan })
  useBusinessLines.setState({ catalog: [line] })
})

afterEach(() => {
  useWorkspace.setState(useWorkspace.getInitialState())
  useTeamStore.setState(useTeamStore.getInitialState())
  useBusinessLines.setState(useBusinessLines.getInitialState())
  plan.mockReset()
})

test('a legacy directory entry is shown only on request and saved explicitly in the selected team', async () => {
  const original = JSON.stringify([{ name: '支付', description: '旧版支付' }, { name: '交易', description: '售后', tone: 'amber' }])
  localStorage.setItem('railmark.business-lines.v1', original)
  await render(<DirectionEditorDialog open existingNames={['支付']} onClose={vi.fn()} onSaved={vi.fn()} />)
  await expect.element(page.getByText('旧版支付')).not.toBeInTheDocument()
  await page.getByRole('button', { name: '核对旧目录' }).click()
  await expect.element(page.getByText('同名，需改名')).toBeVisible()
  await page.getByRole('button', { name: '填入交易' }).click()
  expect(plan).not.toHaveBeenCalled()
  await page.getByRole('button', { name: '创建业务线' }).click()
  expect(plan).toHaveBeenCalledWith({ kind: 'line', line: {
    id: 0, name: '交易', description: '售后', tone: 'amber', ownerId: 0, archivedAt: '',
  } }, 7)
  expect(localStorage.getItem('railmark.business-lines.v1')).toBe(original)
})

function directionPage(data: Workspace, onCreateRequirement = vi.fn()) {
  return <DirectionView direction={line.name} versions={data.versions} versionSortMode="custom"
    requirements={data.requirements} projects={[]} onCreateRequirement={onCreateRequirement}
    onEditDirection={vi.fn()} onOpenRequirement={vi.fn()} onOpenVersion={vi.fn()}
    onSelectDirection={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} />
}

test('creates from an empty line without requiring any version or project', async () => {
  const create = vi.fn()
  await render(directionPage(planned, create))
  await page.getByRole('button', { name: '新建需求' }).click()
  expect(create).toHaveBeenCalledWith('支付')
})

test('the archived line remains accessible in the sidebar without offering new scope', async () => {
  const archived = { ...line, archivedAt: '2026-12-16' }
  useBusinessLines.setState({ catalog: [archived] })
  const select = vi.fn()
  await render(
    <SidebarProvider>
      <SidebarDirections requirements={[]} activeDirection="支付" directionActive onSelect={select} onNewDirection={vi.fn()} />
      {directionPage(planned)}
    </SidebarProvider>,
  )
  await page.getByRole('button', { name: /支付.*已归档/ }).click()
  expect(select).toHaveBeenCalledWith('支付')
  await expect.element(page.getByRole('button', { name: '新建需求' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '编辑业务线' })).toBeVisible()
})

function fixture(): Workspace {
  const data = structuredClone(planned)
  data.versions = [12, 13].map((id, index) => ({
    id, name: `V${index + 1}`, state: 'open', startDate: '', releaseDate: '', description: '',
    sortOrder: index, pinned: false, health: 'on_track',
  }))
  data.planning!.lines.push({ ...line, id: 2, name: '交易', tone: 'cyan' })
  useWorkspace.setState({ data })
  return data
}

test('a goal can be saved from a line without any requirements, and creation carries both axes', async () => {
  const data = fixture()
  const create = vi.fn()
  await render(directionPage(data, create))
  await page.getByRole('button', { name: '支付 × V1' }).click()
  await page.getByRole('textbox', { name: '本期目标' }).fill('支持退款重试')
  await page.getByRole('button', { name: '保存目标' }).click()
  expect(plan).toHaveBeenCalledWith({ kind: 'goal', goal: {
    businessLineId: 1, versionId: 12, goal: '支持退款重试', ownerId: 0,
  } }, 7)
  await page.getByRole('button', { name: '在支付 × V1新建需求' }).click()
  expect(create).toHaveBeenCalledWith('支付', 12)
})

function withRequirements() {
  const data = fixture()
  data.planning!.goals.push({ businessLineId: 1, versionId: 12, ownerId: 44, goal: '支持退款重试' })
  data.requirements = ['done', 'in_progress', 'canceled', 'done', 'todo', 'backlog'].map((state, i): Requirement => ({
    id: i + 1, versionId: i === 5 ? 0 : 12, parentId: [3, 4].includes(i) ? 2 : 0,
    title: ['完善退款接口', '重复提交保护', '优化文案', '重试入口', '展示错误提示', '退款对账'][i], key: `RM-${i + 1}`,
    category: 'business', direction: line.name, businessLineId: line.id, priority: 'none', workflowId: 0,
    state, labels: [], assignee: '', squadId: 0, background: '', implementation: '', scope: '', acceptance: '',
    sourceUrl: '', projects: [], latestLog: '', updatedAt: '2026-12-16T08:00:00Z', sortOrder: i,
  }))
  useWorkspace.setState({ data: structuredClone(data) })
  return data
}

test('the version shares the same goal, excludes canceled items and lists children separately', async () => {
  withRequirements()
  const open = vi.fn()
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} onOpen={open} />)
  const cell = page.getByRole('button', { name: '支付 × V1' })
  await expect.element(cell.getByText('支持退款重试')).toBeVisible()
  await expect.element(cell.getByText('1 / 2 已完成')).toBeVisible()
  await expect.element(cell.getByText('子任务 2')).toBeVisible()
  await expect.element(cell.getByText('未指派 1')).toBeVisible()
  await cell.click()
  await expect.element(page.getByRole('textbox', { name: '本期目标' })).toHaveValue('支持退款重试')
  await expect.element(page.getByRole('button', { name: '移除空计划' })).not.toBeInTheDocument()
  await page.getByText('重复提交保护').click()
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 2 }))
  await page.getByRole('button', { name: '全部规划' }).click()
  await expect.element(page.getByRole('button', { name: '交易 × V2' })).toBeVisible()
})

test('a version owner can be assigned separately from the line and the goal', async () => {
  const data = fixture()
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '负责人：未指定' }).click()
  await page.getByText('小林', { exact: true }).click()
  expect(plan).toHaveBeenCalledWith({ kind: 'version', version: { ...data.versions[0], ownerId: 44 } }, 7)
})

test('moves a waiting issue by preview from the scope cell without saving on cancel', async () => {
  withRequirements()
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '支付 × 待排期' }).click()
  await page.getByRole('button', { name: '调整 RM-6 的版本' }).click()
  const preview = page.getByRole('region', { name: '批量调整预览' })
  await preview.getByRole('button', { name: '取消' }).click()
  expect(plan).not.toHaveBeenCalled()
  await page.getByRole('button', { name: '调整 RM-6 的版本' }).click()
  await preview.getByRole('button', { name: '确认调整' }).click()
  expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [6], versionId: 12 }, 7)
})

test('a competing Web goal is preserved on rejection and the edited text can be reviewed against it', async () => {
  useWorkspace.setState({ plan: useWorkspace.getInitialState().plan })
  await WorkspaceAdapter.plan({ kind: 'line', line: { ...line, id: 0 } }, 0)
  const versionId = await WorkspaceAdapter.saveVersion({ ...fixture().versions[0], id: 0 })
  await useWorkspace.getState().reload()
  const before = useWorkspace.getState().data!.planning!
  await render(<ScopePanel versionId={versionId} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '支付 × V1' }).click()
  const text = page.getByRole('textbox', { name: '本期目标' })
  await text.fill('我的退款方案')
  const competing = { businessLineId: line.id, versionId, ownerId: 44, goal: '另一端的退款方案' }
  await WorkspaceAdapter.plan({ kind: 'goal', goal: competing }, before.revision)
  await page.getByRole('button', { name: '保存目标' }).click()
  await expect.element(page.getByText(/修订冲突/)).toBeVisible()
  await expect.element(text).toHaveValue('我的退款方案')
  await page.getByRole('button', { name: '读取最新规划' }).click()
  await expect.element(page.getByText(/当前目标为「另一端的退款方案」/)).toBeVisible()
  await expect.element(text).toHaveValue('我的退款方案')
  expect((await WorkspaceAdapter.loadWorkspace()).planning?.goals).toEqual([competing])
  await page.getByRole('button', { name: '采用最新值' }).click()
  await text.fill('合并的退款目标')
  await page.getByRole('button', { name: '保存目标' }).click()
  await expect.element(page.getByText('目标已保存')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).planning?.goals).toEqual([{ ...competing, goal: '合并的退款目标' }])
})

test('a single directory write renames 100 items and keeps the local pin across reads', async () => {
  useWorkspace.setState({ plan: useWorkspace.getInitialState().plan })
  const sample = withRequirements().requirements[0]
  const requirements = Array.from({ length: 100 }, (_, index) => ({ ...sample, versionId: 0, id: index + 1, key: `RM-${index + 1}` }))
  const data = { ...planned, requirements }
  window.localStorage.setItem('railmark.web_workspace.v1', JSON.stringify(data))
  await useWorkspace.getState().reload()
  const onSaved = vi.fn()
  await render(<DirectionEditorDialog open editing={{ ...line, total: 100, done: 100, open: 0, pinned: false, versionIds: [], projectIds: [] }}
    existingNames={['支付']} onClose={vi.fn()} onSaved={onSaved} />)
  const write = vi.spyOn(WorkspaceAdapter, 'plan')
  const saveRequirement = vi.spyOn(WorkspaceAdapter, 'saveRequirement')
  await page.getByRole('textbox', { name: '业务线名称' }).fill('支付中心')
  const pin = page.getByRole('switch', { name: '在侧栏与工作台置顶展示' })
  await pin.click({ force: true })
  await expect.element(pin).toBeChecked()
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect.poll(() => onSaved.mock.calls).toEqual([['支付中心']])
  await useWorkspace.getState().reload()
  expect(write).toHaveBeenCalledTimes(1)
  expect(saveRequirement).not.toHaveBeenCalled()
  expect(useBusinessLines.getState().catalog).toEqual([{ ...line, name: '支付中心', pinned: true }])
  expect(useWorkspace.getState().data!.requirements.filter(r => r.businessLineId === 1 && r.direction === '支付中心')).toHaveLength(100)
})

test('the scope of a released version keeps unassigned and stale references visible as read-only work', async () => {
  const data = withRequirements()
  data.versions[0].state = 'released'
  data.requirements[0].businessLineId = 0
  data.requirements[0].direction = ''
  data.requirements[2].businessLineId = 93
  useWorkspace.setState({ data })
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '未归属 × V1' }).click()
  await expect.element(page.getByText('完善退款接口')).toBeVisible()
  await page.getByRole('button', { name: '待核对 #93 × V1' }).click()
  await expect.element(page.getByText('优化文案')).toBeVisible()
  await expect.element(page.getByRole('textbox', { name: '本期目标' })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: /新建需求|调整 RM-/ })).not.toBeInTheDocument()
})

test('a 1000 issue, 100 person, 20 version planning table uses the loaded workspace for all cells', async () => {
  const data = withRequirements()
  const sample = data.requirements[0]
  data.planning!.lines = Array.from({ length: 10 }, (_, i) => ({ ...line, id: i + 1, name: `业务线 ${i + 1}` }))
  data.versions = Array.from({ length: 20 }, (_, i) => ({ ...data.versions[0], id: i + 12, name: `V${i + 1}` }))
  data.requirements = Array.from({ length: 1000 }, (_, i) => ({
    ...sample, id: i + 1, key: `RM-${i + 1}`, businessLineId: i % 10 + 1, direction: `业务线 ${i % 10 + 1}`,
    versionId: Math.floor(i / 10) % 20 + 12, assigneeActorId: i % 100 + 1,
  }))
  const member = useTeamStore.getState().actors[0]
  useTeamStore.setState({ actors: Array.from({ length: 100 }, (_, i) => ({ ...member, id: i + 1, displayName: `成员 ${i + 1}` })) })
  useWorkspace.setState({ data })
  const reads = vi.spyOn(WorkspaceAdapter, 'loadWorkspace')
  const start = performance.now()
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  const initial = performance.now()
  await page.getByRole('button', { name: '全部规划' }).click()
  const last = page.getByRole('button', { name: '业务线 10 × V20' })
  await expect.element(last.getByText('5 / 5 已完成')).toBeInTheDocument()
  const end = performance.now()
  expect(reads).not.toHaveBeenCalled()
  expect(plan).not.toHaveBeenCalled()
  console.info('范围表渲染耗时（毫秒）', Math.round(initial - start), '展开到末格可读（含点击）', Math.round(end - initial))
})

test('a narrow screen has a usable search field and an in-place goal editor', async () => {
  await page.viewport(390, 844)
  const data = withRequirements()
  await render(<div className="p-4 text-sm">{directionPage(data)}</div>)
  const search = page.getByRole('textbox', { name: '搜索业务线需求' }).element()
  expect(search.getBoundingClientRect().width).toBeGreaterThan(150)
  await page.getByRole('button', { name: '支付 × V1' }).click()
  await expect.element(page.getByRole('textbox', { name: '本期目标' })).toBeVisible()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
})

test('the explicit restore operation keeps the historical owner and line identity', async () => {
  const archived = { ...line, archivedAt: '2026-12-16' }
  await render(<DirectionEditorDialog open editing={{ ...archived, total: 1, done: 1, open: 0, pinned: false, versionIds: [12], projectIds: [] }}
    existingNames={['支付']} onClose={vi.fn()} onSaved={vi.fn()} />)
  await page.getByRole('button', { name: '恢复业务线' }).click()
  expect(plan).toHaveBeenCalledWith({ kind: 'line', line }, 7)
})

test('members can read goals and propose issues without changing the plan', async () => {
  const members = useTeamStore.getState().teams.map(team => ({ ...team, role: 'member' as const }))
  useTeamStore.setState({ teams: members })
  withRequirements()
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '支付 × V1' }).click()
  await expect.element(page.getByRole('button', { name: '负责人：未指定' })).toBeDisabled()
  await expect.element(page.getByRole('button', { name: '在支付 × V1新建需求' })).toBeVisible()
  await expect.element(page.getByRole('button', { name: '保存目标' })).not.toBeInTheDocument()
  expect(plan).not.toHaveBeenCalled()
})

test('an empty plan changes before removal is confirmed', async () => {
  const data = fixture()
  const goal = { businessLineId: line.id, versionId: 12, goal: '重试', ownerId: 0 }
  useWorkspace.setState({ data: { ...data, planning: { ...data.planning!, goals: [goal] } } })
  await render(<ScopePanel versionId={12} onCreate={vi.fn()} />)
  await page.getByRole('button', { name: '支付 × V1' }).click()
  await page.getByRole('button', { name: '移除空计划' }).click()
  const planning = { ...data.planning!, revision: 8, goals: [{ ...goal, goal: '新目标' }] }
  useWorkspace.setState({ data: { ...data, planning } })
  await expect.element(page.getByRole('button', { name: '确认移除' })).toBeDisabled()
  expect(plan).not.toHaveBeenCalled()
})
