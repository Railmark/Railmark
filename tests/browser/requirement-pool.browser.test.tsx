import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { emptyVersionFilters, useVersionLists } from '@/components/workspace/version/version-list-state'
import { BatchPlanning } from '@/components/workspace/version/batch-planning'
import { PoolPlanner } from '@/components/workspace/pool/pool-planner'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { VersionView } from '@/components/workspace/version/version-view'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { handoffSnapshot } from '@/lib/planning/handoff'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'

const version: Version = {
  id: 2, name: 'V1', startDate: '2026-12-01', releaseDate: '2026-12-25',
  description: '', state: 'open', sortOrder: 1, health: 'on_track', pinned: false,
}
const item: Requirement = {
  id: 1, key: 'RM-1', title: '退款失败允许重试', updatedAt: '2026-12-16T08:00:00+08:00',
  versionId: 2, parentId: 0, category: 'business', direction: '支付', priority: 'medium',
  background: '', scope: '', implementation: '', acceptance: '', sourceUrl: '', latestLog: '',
  labels: [], assignee: '', squadId: 771, workflowId: 0, state: 'backlog', sortOrder: 1, projects: [],
}
const data: Workspace = {
  versions: [version], requirements: [item, { ...item, id: 2, key: 'RM-2', title: '收款', state: 'done' }],
  projects: [], projectGrouping: false, lastVersionId: 2, versionSortMode: 'manual',
  planning: { revision: 5, lines: [], goals: [], assignments: [], handoffs: [] },
}

beforeEach(({ onTestFinished }) => {
  sessionStorage.clear(); setGlobalArchetype('studio')
  onTestFinished(() => localStorage.removeItem(ARCHETYPE_GLOBAL_KEY))
  useVersionLists.setState({ filters: {}, openRows: {} }); useWorkspace.setState({ data, error: '' })
})

test('按失效小队分组保留需求，切看板仍沿用工作状态筛选', async () => {
  await page.viewport(1280, 800)
  useVersionLists.getState().setFilters(2, { ...emptyVersionFilters, groupBy: 'squad', state: 'backlog' })
  await render(<VersionView version={version} requirements={data.requirements} projects={[]} newRequirementId={0}
    onEdit={vi.fn()} onOpen={vi.fn()} onCreate={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} />)
  expect(document.body.textContent).toContain('待核对')
  await expect.element(page.getByText(item.title)).toBeVisible()
  await page.getByRole('tab', { name: '看板视图' }).click()
  await expect.element(page.getByText(item.title)).toBeVisible()
  await expect.element(page.getByText('收款')).not.toBeInTheDocument()
})

test('空团队可仅填标题直接新建，不阻断空正文或无业务线', async () => {
  const save = vi.spyOn(WorkspaceAdapter, 'saveRequirement').mockResolvedValue(99)
  try {
    await page.viewport(1280, 820)
    await render(<div className="h-dvh"><RequirementPool data={{ ...data, versions: [], requirements: [] }} onOpen={vi.fn()} /></div>)
    await page.getByRole('button', { name: '新建需求' }).click()
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
    await expect.element(page.getByRole('textbox', { name: '需求标题' })).toHaveFocus()
    await page.getByRole('button', { name: '创建需求' }).click()
    await expect.element(page.getByText('请填写需求标题')).toBeVisible()
    for (const msg of ['请选择业务线', '请联系管理员创建业务线', /请补充需求描述/]) await expect.element(page.getByText(msg)).not.toBeInTheDocument()
    await page.getByRole('textbox', { name: '需求标题' }).fill('支持快捷创建')
    await page.getByRole('button', { name: '创建需求' }).click()
    await expect.poll(() => save.mock.calls.length).toBe(1)
    expect(save.mock.calls[0][0]).toMatchObject({ title: '支持快捷创建', direction: '' })
  } finally { save.mockRestore() }
})

test('未排期按版本筛选，保留已排期的 backlog，子任务搜索命中主项', async () => {
  await page.viewport(1280, 800)
  const unplanned = { ...item, id: 3, key: 'RM-3', title: '暂未排期', state: 'in_progress', versionId: 0 }
  const child = { ...unplanned, id: 4, key: 'RM-4', title: '重复提交保护', parentId: 3 }
  const next = { ...data, requirements: [...data.requirements, unplanned, child] }
  await render(<RequirementPool data={next} onOpen={vi.fn()} />)
  await expect.element(page.getByText(item.title)).toBeVisible()
  await page.getByRole('button', { name: '更多筛选与分组' }).click()
  await page.getByRole('button', { name: /按版本筛选/ }).click()
  await page.getByRole('option', { name: '未入版' }).click()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await expect.element(page.getByText(item.title)).not.toBeInTheDocument()
  await expect.element(page.getByRole('region', { name: '需求队列' }).getByText(unplanned.title)).toBeVisible()
  await page.getByRole('textbox', { name: '搜索需求池' }).fill('重复提交保护')
  await expect.element(page.getByRole('region', { name: '需求队列' }).getByText(unplanned.title)).toBeVisible()
})

test('勾选父子项移版只提交一次，越界日期要明确选择，预览无写入', async () => {
  const previous = useWorkspace.getState()
  const plan = vi.fn().mockResolvedValue(undefined)
  const next = { ...data, requirements: [
    { ...item, versionId: 0 }, { ...item, versionId: 0, parentId: 1, id: 2, key: 'RM-2', title: '重试入口', plannedDate: '2027-01-02' },
  ] }
  try {
    useWorkspace.setState({ data: next, plan })
    await render(<RequirementPool data={next} onOpen={vi.fn()} />)
    expect(document.body.textContent).toContain('批量调整')
    await page.getByRole('button', { name: '批量调整' }).click()
    for (const key of ['RM-1', 'RM-2']) {
      ;(page.getByRole('checkbox', { name: `选择 ${key}` }).element() as HTMLInputElement).focus()
      await userEvent.keyboard(' ')
    }
    await page.getByRole('button', { name: /^选择 V1/ }).click()
    await expect.element(page.getByText(/1 条主需求 · 1 条子任务/).last()).toBeVisible()
    await expect.element(page.getByRole('button', { name: '将 2 条移入 V1' })).toBeDisabled()
    await page.getByRole('button', { name: '清空越界日期' }).click()
    expect(plan).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '将 2 条移入 V1' }).click()
    expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [1], versionId: 2, dates: 'keep',
      scheduleById: { 2: { plannedDate: '', plannedStartTime: '', plannedEndTime: '' } } }, 5)
  } finally {
    useWorkspace.setState(previous)
  }
})

test('空版本可先定范围或排人', async () => {
  useWorkspace.setState({ data: { ...data, requirements: [] } })
  await render(<VersionView version={version} requirements={[]} projects={[]} newRequirementId={0}
    onEdit={vi.fn()} onOpen={vi.fn()} onCreate={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} />)
  expect(document.body.textContent).toContain('范围')
  await page.getByRole('tab', { name: '范围' }).click()
  await expect.element(page.getByText(/尚无业务线/)).toBeVisible()
  await page.getByRole('tab', { name: '人员' }).click()
  await expect.element(page.getByRole('region', { name: '人员投入' })).toBeVisible()
})

test('列表能清空计划日，失败时保留当前日期和提示', async () => {
  const previous = useWorkspace.getState()
  const plan = vi.fn().mockRejectedValueOnce(new Error('修订冲突')).mockResolvedValue(undefined)
  const next = { ...data, requirements: [{ ...item, plannedDate: '2026-12-19' }] }
  try {
    useWorkspace.setState({ data: next, plan })
    await render(<RequirementPool data={next} onOpen={vi.fn()} />)
    expect(document.body.textContent).toContain('12-19')
    await page.getByRole('button', { name: /RM-1 计划日/ }).click()
    await page.getByRole('button', { name: '清空日期' }).click()
    await expect.element(page.getByText('修订冲突')).toBeVisible()
    await expect.element(page.getByLabelText('计划日期')).toHaveValue('2026-12-19')
    await page.getByRole('button', { name: '清空日期' }).click()
    expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [1], plannedDate: '' }, 5)
  } finally {
    useWorkspace.setState(previous)
  }
})

test('产品确认筛选按最新一轮状态计算，跨视图可清除', async ({ onTestFinished }) => {
  const previousTeam = useTeamStore.getState()
  onTestFinished(() => useTeamStore.setState(previousTeam))
  useTeamStore.setState({ actors: [9, 99].map(id => ({ id, teamId: previousTeam.activeTeamId, kind: 'human' as const,
    enabled: true, displayName: '成员' + id, userId: 'member-' + id })) })
  const round = { requirementId: 1, actorId: 99, revision: 1, action: 'submit', status: 'product' as const,
    summary: '重试次数', questions: [], productActorId: 9, engineerId: 99, actorName: '小林',
    reason: '', snapshot: handoffSnapshot(item, data.requirements), createdAt: '', local: true }
  const next = { ...data, planning: { ...data.planning!, handoffs: [round, { ...round, requirementId: 2 },
    { ...round, requirementId: 2, status: 'confirmed' as const }] } }
  useVersionLists.getState().setFilters(0, { ...emptyVersionFilters, groupBy: 'membership' })
  await render(<RequirementPool data={next} onOpen={vi.fn()} />)
  await page.getByRole('button', { name: '更多筛选与分组' }).click()
  expect(document.body.textContent).toContain('待产品确认')
  await page.getByRole('button', { name: '待产品确认' }).click()
  await userEvent.keyboard('{Escape}')
  await expect.element(page.getByText('收款')).not.toBeInTheDocument()
  await expect.element(page.getByRole('region', { name: '需求队列' }).getByText(item.title)).toBeVisible()
  await page.getByRole('tab', { name: '状态看板' }).click()
  await page.getByRole('button', { name: '清除待产品确认' }).click()
  await expect.element(page.getByRole('region', { name: '状态看板' }).getByText('收款')).toBeVisible()
})

test('千条需求只渲染首批，能搜索未渲染的最后一条', async () => {
  const previous = useTeamStore.getState()
  const actors = Array.from({ length: 100 }, (_, i) => ({
    kind: 'human' as const, id: i + 1, teamId: 1, displayName: `成员 ${i + 1}`, enabled: true,
  }))
  const versions = Array.from({ length: 20 }, (_, i) => ({ ...version, id: i + 1, name: `V${i + 1}` }))
  const requirements = Array.from({ length: 1000 }, (_, i) => ({
    ...item, key: `RM-${i + 1}`, id: i + 1, title: `需求 ${i + 1}`, versionId: i % 20 + 1, state: 'todo',
    assignee: actors[i % 100].displayName, assigneeActorId: i % 100 + 1,
  }))
  try {
    useTeamStore.setState({ actors })
    const fetches = vi.spyOn(window, 'fetch')
    const plan = vi.spyOn(useWorkspace.getState(), 'plan')
    const start = performance.now()
    await render(<RequirementPool data={{ ...data, versions, requirements }} onOpen={vi.fn()} />)
    const count = document.querySelectorAll('article').length
    console.info('需求池 1000 × 100 × 20', performance.now() - start, 'ms', count, 'rows', fetches.mock.calls.length, 'fetch', plan.mock.calls.length, 'writes')
    expect(count).toBeLessThanOrEqual(60)
    expect(fetches).not.toHaveBeenCalled()
    expect(plan).not.toHaveBeenCalled()
    await page.getByRole('textbox', { name: '搜索需求池' }).fill('需求 1000')
    await expect.element(page.getByRole('region', { name: '需求队列' }).getByText('需求 1000')).toBeVisible()
  } finally {
    useTeamStore.setState(previous)
  }
})

test('无云 Web 通过批量调整携带子任务入版，重新读取保留状态和负责人，缺少投入时能补排', async () => {
  const previous = useTeamStore.getState()
  const actor = { id: 13, teamId: 1, enabled: true, kind: 'human' as const, displayName: '小林' }
  try {
    useTeamStore.setState({ activeTeamId: 1, actors: [{ ...actor, id: 12 }, actor], user: null,
      teams: [{ id: 1, source: 'local', role: 'owner', name: '本地测试', issuePrefix: 'RM' }] })
    const target = await WorkspaceAdapter.saveVersion({ ...version, id: 0 })
    const id = await WorkspaceAdapter.saveRequirement({
      ...item, id: 0, versionId: 0, squadId: 0, assigneeActorId: 13, assignee: '小林',
    })
    await WorkspaceAdapter.quickCreateSubIssue(id, '重试入口', 'medium', '', undefined, 1)
    await useWorkspace.getState().reload()
    const loaded = useWorkspace.getState().data!
    await render(<RequirementPool data={loaded} onOpen={vi.fn()} />)
    await page.getByRole('button', { name: '批量调整' }).click()
    await page.getByRole('button', { name: '全选当前结果' }).click()
    await page.getByRole('button', { name: /^选择 V1/ }).click()
    await expect.element(page.getByText(/小林 · 未入版/)).toBeVisible()
    await page.getByRole('button', { name: '将 2 条移入 V1' }).click()
    await expect.element(page.getByRole('button', { name: '将 2 条移入 V1' })).not.toBeInTheDocument()
    const result = await WorkspaceAdapter.loadWorkspace()
    expect(result.requirements).toMatchObject([
      { id, versionId: target, state: 'backlog', assigneeActorId: 13 },
      { parentId: id, versionId: target, state: 'todo' },
    ])
    await page.getByRole('button', { name: '补充排期' }).click()
    expect(useWorkspace.getState().versionId).toBe(target)
    expect(useVersionLists.getState().filters[target]?.viewMode).toBe('staffing')
  } finally {
    useTeamStore.setState(previous)
  }
})

test('已发布版本只读，列表及看板不显示改状态和优先级操作', async () => {
  const released = { ...version, state: 'released' }
  useWorkspace.setState({ data: { ...data, versions: [released] } })
  await render(<VersionView version={released} requirements={data.requirements} projects={[]} newRequirementId={0}
    onEdit={vi.fn()} onOpen={vi.fn()} onCreate={vi.fn()} onProject={vi.fn()} onGit={vi.fn()} />)
  expect(page.getByRole('button', { name: /修改优先级|需求状态|批量调整/ }).elements()).toHaveLength(0)
  await page.getByRole('tab', { name: '看板视图' }).click()
  expect(page.getByRole('button', { name: /修改优先级|快速添加需求/ }).elements()).toHaveLength(0)
})

test('按负责人筛选时，日历仅显示实际命中的子任务计划日', async () => {
  await page.viewport(1280, 800)
  const tasks = [{ ...item, plannedDate: '2026-12-18', assigneeActorId: 11 },
    { ...item, id: 3, key: 'RM-3', parentId: 1, title: '防止重复提交', plannedDate: '2026-12-22', assigneeActorId: 12 }]
  useVersionLists.getState().setFilters(0, { ...emptyVersionFilters, viewMode: 'calendar', actorId: 12 })
  await render(<RequirementPool data={{ ...data, requirements: tasks }} onOpen={vi.fn()} />)
  expect(document.querySelector('[data-planned-date="2026-12-22"]')?.textContent).toContain('防止重复提交')
  expect(document.querySelector('[data-planned-date="2026-12-18"]')).toBeNull()
})

test('批量预览期间他人改动显示差异，旧预览不能提交，取消不写入', async () => {
  const previous = useWorkspace.getState()
  const onClose = vi.fn()
  const plan = vi.fn()
  try {
    useWorkspace.setState({ plan })
    const renderBatch = (value: Workspace) =>
      <BatchPlanning data={value} initialVersionId={0} ids={[1]} onClose={onClose} />
    const view = await render(renderBatch(data))
    await expect.element(page.getByRole('button', { name: '确认调整' })).toBeEnabled()
    await view.rerender(renderBatch({ ...data, planning: { ...data.planning!, revision: 6 },
      requirements: [{ ...item, plannedDate: '2026-12-17' }] }))
    await expect.element(page.getByText(/原值 V1/)).toBeVisible()
    await expect.element(page.getByText('2026-12-17')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '确认调整' })).toBeDisabled()
    await page.getByRole('button', { name: '取消' }).click()
    expect(onClose).toHaveBeenCalledOnce()
    expect(plan).not.toHaveBeenCalled()
  } finally {
    useWorkspace.setState(previous)
  }
})

test('单选子项不能移版，可改派给指定同名成员，提交不包含父项', async () => {
  const previous = useWorkspace.getState()
  const team = useTeamStore.getState()
  const onClose = vi.fn()
  const plan = vi.fn().mockResolvedValue(undefined)
  try {
    useTeamStore.setState({ actors: [12, 13].map(id => ({ id, teamId: 1, kind: 'human' as const, displayName: '小林', enabled: true })) })
    useWorkspace.setState({ plan })
    await render(<BatchPlanning data={{ ...data, requirements: [item, { ...item, parentId: 1, id: 2, key: 'RM-2' }] }}
      initialVersionId={0} ids={[2]} onClose={onClose} />)
    await expect.element(page.getByText('请同时勾选主需求')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '确认调整' })).toBeDisabled()
    await page.getByRole('tab', { name: '负责人' }).click()
    await page.getByRole('button', { name: /目标负责人/ }).click()
    await page.getByRole('option', { name: /小林 · #13/ }).click()
    await page.getByRole('button', { name: '确认调整' }).click()
    expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [2], assigneeActorId: 13 }, 5)
  } finally { useWorkspace.setState(previous); useTeamStore.setState(team) }
})

test('PoolPlanner 未修改时静默同步修订号，修改后并发变更仍提示重新预览', async () => {
  const renderPool = (value: Workspace) => <PoolPlanner data={value} ids={[1]} single={2} onCancel={vi.fn()} onSaved={vi.fn()} />
  const view = await render(renderPool(data))
  await view.rerender(renderPool({ ...data, planning: { ...data.planning!, revision: 6 } }))
  await expect.element(page.getByText('规划已更新，请核对当前值并重新预览。')).not.toBeInTheDocument()
  await page.getByRole('button', { name: '移出版本' }).click()
  await view.rerender(renderPool({ ...data, planning: { ...data.planning!, revision: 7 } }))
  await expect.element(page.getByText('规划已更新，请核对当前值并重新预览。')).toBeVisible()
  await expect.element(page.getByRole('button', { name: '确认移出版本' })).toBeDisabled()
})
