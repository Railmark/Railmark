import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { useVersionLists } from '@/components/workspace/version/version-list-state'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import type { Workspace } from '@/lib/mygo'
import { useTeamStore } from '@/lib/cloud/team-store'
import { ARCHETYPE_GLOBAL_KEY, setGlobalArchetype } from '@/lib/page-archetype'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { makeReq, makeVersion } from './dashboard-fixture'

const versions = [
  makeVersion({ id: 1, name: 'v2.8 支付', startDate: '2026-12-04', releaseDate: '2026-12-18' }),
  makeVersion({ id: 2, name: 'v2.9 交易', startDate: '2026-12-10', releaseDate: '2026-12-24' }),
  makeVersion({ id: 3, name: 'v2.7 已发', state: 'released' }),
]
const requirements = [
  makeReq({ id: 1, title: '退款超时', direction: '', versionId: 0, plannedDate: '2026-12-21' }),
  makeReq({ id: 2, title: '渠道筛选', direction: '', versionId: 0, plannedDate: '2026-12-18' }),
  makeReq({ id: 3, title: '发货通知', direction: '', versionId: 3, state: 'done' }),
]
const data: Workspace = { requirements, versions, projects: [], projectGrouping: false, versionSortMode: 'manual', lastVersionId: 0,
  planning: { revision: 5, lines: [], assignments: [], handoffs: [], goals: [] } }
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const tab = (name: string) => page.getByRole('tab', { name })
const mount = () => render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
const title = () => page.getByRole('textbox', { name: '需求标题' })

async function describeIssue() {
  await button(/未归属.* 业务线$/).click()
  await page.getByRole('option', { name: /新建业务线/ }).click()
  await page.getByRole('textbox', { name: '新业务线名称' }).fill('退款通知')
  const editor = page.getByRole('textbox', { name: '需求正文' })
  await expect.element(editor).toBeVisible()
  await page.elementLocator(editor.element().querySelector('p')!).click()
  await userEvent.keyboard('避免重复发送')
}

beforeEach(async ({ onTestFinished }) => {
  sessionStorage.clear()
  setGlobalArchetype('studio')
  const original = useWorkspace.getState(), team = useTeamStore.getState(), lists = useVersionLists.getState()
  onTestFinished(() => {
    localStorage.removeItem(ARCHETYPE_GLOBAL_KEY)
    useTeamStore.setState(team); useWorkspace.setState(original); useVersionLists.setState(lists)
  })
  useVersionLists.setState({ filters: {}, openRows: {} })
  useWorkspace.setState({ data, error: '', view: 'version', versionId: 0 })
  await page.viewport(1440, 900)
})

test('原地新建保留草稿，越界先确认，再保存到真实本地工作区，撤销创建须经删除确认', async () => {
  useTeamStore.setState({ activeTeamId: 1, teams: [{ id: 1, name: '测试', issuePrefix: 'RM', role: 'owner', source: 'local' }], user: null })
  const target = await WorkspaceAdapter.saveVersion({ ...versions[0], id: 0 })
  await useWorkspace.getState().reload()
  function Live() {
    const workspace = useWorkspace(s => s.data)
    return workspace && <div className="h-dvh"><RequirementPool data={workspace} onOpen={vi.fn()} /></div>
  }
  await render(<Live />)
  await button('新建需求').click()
  await title().fill('跨端补发通知')
  await button('问题修复').click()
  await describeIssue()
  vi.setSystemTime(new Date(2026, 11, 12))
  try {
    await button(/^计划日期/).click()
    await page.getByRole('grid').getByText('21', { exact: true }).click()
  } finally { vi.useRealTimers() }
  await button(/^选择 v2.8/).click()
  await expect.element(button('创建需求')).toBeDisabled()
  await userEvent.keyboard('{Escape}')
  await tab('日历').click()
  await button('继续新建').click()
  await expect.element(title()).toHaveValue('跨端补发通知')
  await expect.element(page.getByText('计划日 2026-12-21 超出版本范围')).toBeVisible()
  await expect.element(button('问题修复')).toHaveAttribute('aria-pressed', 'true')
  await expect.element(page.getByRole('textbox', { name: '需求正文' }).getByText('避免重复发送', { exact: true })).toBeVisible()
  await button('调整到 2026-12-18').click()
  await button('创建需求').click()
  await expect.element(button('撤销创建')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).requirements).toMatchObject([
    { title: '跨端补发通知', category: 'fix', direction: '退款通知', background: '避免重复发送', plannedDate: '2026-12-18', versionId: target, state: 'backlog' },
  ])
  await button('撤销创建').click()
  await expect.element(page.getByRole('alertdialog')).toBeVisible()
  await button('删除需求').click()
  await expect.element(title()).toHaveValue('跨端补发通知')
  expect((await WorkspaceAdapter.loadWorkspace()).requirements).toHaveLength(0)
  await expect.element(button('创建需求')).toBeEnabled()
})

test('从看板按状态新建，切去另一条审阅后能继续填写，未提交不写入', async () => {
  const save = vi.spyOn(WorkspaceAdapter, 'saveRequirement')
  await mount()
  await tab('状态看板').click()
  await button('在开发中快速添加需求').click()
  await title().fill('退款进度')
  await button(/^审阅 RM-2/).click()
  await expect.element(page.getByRole('heading', { name: '渠道筛选' })).toBeVisible()
  await button('继续新建').click()
  await expect.element(title()).toHaveValue('退款进度')
  await expect.element(button(/开发中 状态/)).toHaveTextContent('开发中')
  await button('放弃草稿').click()
  await page.getByRole('dialog').getByRole('button', { name: '放弃草稿' }).click()
  await expect.element(tab('状态看板')).toHaveAttribute('aria-selected', 'true')
  expect(save).not.toHaveBeenCalled()
})

test('收起和展开队列后继续填写原草稿，保留分隔线键盘设置的宽度', async () => {
  await mount()
  const divider = page.getByRole('separator', { name: '调整列表与详情宽度' })
  const queue = page.getByRole('region', { name: '需求队列' })
  await expect.element(divider).toBeVisible()
  const original = queue.element().getBoundingClientRect().width
  divider.element().focus()
  await userEvent.keyboard('{ArrowRight}')
  await expect.poll(() => queue.element().getBoundingClientRect().width).toBeGreaterThan(original)
  const width = queue.element().getBoundingClientRect().width
  await button('新建需求').click()
  await title().fill('比较渠道')
  await button('收起左侧列表').click()
  await expect.element(queue).not.toBeInTheDocument()
  await expect.element(title()).toHaveValue('比较渠道')
  await button('展开左侧列表').click()
  await expect.element(queue).toBeVisible()
  await expect.poll(() => Math.abs(queue.element().getBoundingClientRect().width - width)).toBeLessThan(2)
  await expect.element(title()).toHaveValue('比较渠道')
})

test('批量安排切换日历能继续，计划日处理仅作用于已选范围', async () => {
  const plan = vi.fn().mockResolvedValue(undefined)
  useWorkspace.setState({ plan })
  await mount()
  await button('批量调整').click()
  await button(/^切换选择 RM-1/).click()
  await button(/^选择 v2.8/).click()
  await button('移到最近边界').click()
  await tab('日历').click()
  await button('继续调整 1').click()
  await expect.element(button('将 1 条移入 v2.8')).toBeEnabled()
  await button(/^切换选择 RM-2/).click()
  await expect.element(button('将 2 条移入 v2.8')).toBeDisabled()
  await page.getByRole('textbox', { name: '搜索需求池' }).fill('渠道')
  await expect.element(page.getByText('已选 2 条，含筛选外 1 条')).toBeVisible()
  await button('保留并标记').click()
  await button('将 2 条移入 v2.8').click()
  expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [1, 2], versionId: 1, dates: 'keep' }, 5)
})

test('超宽屏相邻排期行的悬停背景间隔为 4px，点击范围连续且不移动', async () => {
  await page.viewport(2347, 1127)
  await mount()
  await button(/^安排版本 · /).click()
  const first = button(/^选择 v2.8/).element()
  const second = button(/^选择 v2.9/)
  await expect.poll(() => first.closest('[data-placement]')?.hasAttribute('data-entering')).toBe(false)
  const rect = second.element().getBoundingClientRect()
  await second.hover()
  const style = (node: Element) => getComputedStyle(node, '::before')
  const gap = rect.top - first.getBoundingClientRect().bottom
  expect(Math.abs(gap)).toBeLessThan(0.1)
  expect(parseFloat(style(first).bottom) + parseFloat(style(second.element()).top)).toEqual(4)
  expect(second.element().getBoundingClientRect().top).toEqual(rect.top)
  await second.click()
  await expect.element(second).toHaveAttribute('aria-pressed', 'true')
  await expect.element(button(/^移入 v2.9/)).toBeEnabled()
})

test('手机从底栏定位越界选项，返回后仍能在同一队列操作', async () => {
  await page.viewport(390, 844)
  await mount()
  await button(/^审阅 RM-1/).click()
  await button(/^安排版本 · /).click()
  await button('查看越界选项').click()
  await expect.element(button('保留并标记')).toHaveFocus()
  expect(button('保留并标记').element().getBoundingClientRect().bottom).toBeLessThan(844)
  await userEvent.keyboard('{Escape}')
  await button('返回队列').click()
  await expect.element(button(/^审阅 RM-1/)).toBeVisible()
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
})

test('需求池中按 C 原地新建，保存后再次按 C 是全新草稿', async () => {
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.poll(() => !!useWorkspace.getState().data).toBe(true)
  await button('需求池').click()
  await expect.element(tab('评审队列')).toBeVisible()
  await userEvent.keyboard('c')
  await title().fill('授权回调')
  await describeIssue()
  expect(page.getByRole('dialog').elements()).toHaveLength(0)
  await button('创建需求').click()
  await expect.element(button('撤销创建')).toBeVisible()
  await userEvent.keyboard('c')
  await expect.element(title()).toHaveValue('')
  await expect.element(page.getByRole('textbox', { name: '需求正文' })).not.toMatchTextContent('避免重复发送')
})

test('单条安排版本并撤销时同时恢复原计划日，回读一致', async () => {
  useTeamStore.setState({ activeTeamId: 1, teams: [{ id: 1, name: '测试', issuePrefix: 'RM', role: 'owner', source: 'local' }], user: null })
  const target = await WorkspaceAdapter.saveVersion({ ...versions[0], id: 0 })
  const issue = await WorkspaceAdapter.saveRequirement({ ...requirements[0], id: 0 })
  await useWorkspace.getState().reload()
  function Live() {
    const workspace = useWorkspace(s => s.data)
    return workspace && <div className="h-dvh"><RequirementPool data={workspace} onOpen={vi.fn()} /></div>
  }
  await render(<Live />)
  await button(/^安排版本 · /).click()
  await button('移到最近边界').click()
  await button(/^移入 v2.8/).click()
  await expect.element(button('撤销调整')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).requirements[0]).toMatchObject({
    id: issue, versionId: target, plannedDate: '2026-12-18',
  })
  await button('撤销调整').click()
  await expect.element(page.getByText('已撤销调整')).toBeVisible()
  expect((await WorkspaceAdapter.loadWorkspace()).requirements[0]).toMatchObject({
    id: issue, versionId: 0, plannedDate: '2026-12-21',
  })
})

test('HeroUI 视图支持键盘切换，从日历进入审阅再返回时保留当前日历视图', async () => {
  await mount()
  tab('评审队列').element().focus()
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(tab('状态看板')).toHaveAttribute('aria-selected', 'true')
  await userEvent.keyboard('{ArrowRight}')
  await expect.element(tab('日历')).toHaveAttribute('aria-selected', 'true')
  const calEvent = page.getByRole('button', { name: /RM-1\s*退款超时/ })
  await expect.element(calEvent).toBeVisible()
  expect(calEvent.element().closest('[title]')).toBeNull()
  await calEvent.click()
  await expect.element(button('返回日历')).toBeVisible()
  await button('返回日历').click()
  await expect.element(tab('日历')).toHaveAttribute('aria-selected', 'true')
  await expect.element(calEvent).toBeVisible()
})

test('保存失败保留草稿，修复前不会报成功或自动关闭', async () => {
  const save = vi.spyOn(WorkspaceAdapter, 'saveRequirement').mockRejectedValue(new Error('写入失败，请重试'))
  const view = await mount()
  await button('新建需求').click()
  await title().fill('回调失败提示')
  await describeIssue()
  await button('创建需求').click()
  await expect.element(page.getByText('写入失败，请重试')).toBeVisible()
  await expect.element(title()).toHaveValue('回调失败提示')
  await expect.element(button('创建需求')).toBeEnabled()
  expect(button('撤销创建').elements()).toHaveLength(0)
  expect(save).toHaveBeenCalledOnce()
  await view.unmount()
  await mount()
  const original = useTeamStore.getState().activeTeamId
  useTeamStore.setState({ activeTeamId: original + 1 })
  await expect.element(button('新建需求')).toBeVisible()
  await expect.element(button('继续新建')).not.toBeInTheDocument()
  useTeamStore.setState({ activeTeamId: original })
  await button('继续新建').click()
  await expect.element(title()).toHaveValue('回调失败提示')
  await button('创建需求').click()
  await expect.element(page.getByText('写入失败，请重试')).toBeVisible()
  expect(save.mock.calls[1][1]).toBe(save.mock.calls[0][1])
})

test('筛入已发布版本能查阅已完成内容，版本和需求只读', async () => {
  await mount()
  await button('更多筛选与分组').click()
  await button(/按版本筛选/).click()
  await page.getByRole('option', { name: 'v2.7 已发' }).click()
  await page.getByRole('button', { name: '完成', exact: true }).click()
  await expect.element(page.getByRole('heading', { name: '发货通知' })).toBeVisible()
  expect(button(/选择 v2|新建需求|批量调整|修改优先级|修改「发货通知」/).elements()).toHaveLength(0)
  await tab('状态看板').click()
  await expect.element(page.getByRole('region', { name: '状态看板' }).getByText('发货通知')).toBeVisible()
  expect(button(/新建需求/).elements()).toHaveLength(0)
})

test('窄屏新建收起多余工具保留唯一返回入口，切回队列保留关键词和草稿', async () => {
  await page.viewport(390, 844)
  await mount()
  const search = page.getByRole('textbox', { name: '搜索需求池' })
  await search.fill('退款')
  await button('新建需求').click()
  await title().fill('测试草稿恢复')
  await button('属性与创建').click()
  await expect.element(button('创建需求')).toBeVisible()
  await button('返回正文').click()
  await expect.element(button('收起草稿')).toBeVisible()
  expect(search.elements()).toHaveLength(0)
  await button('收起草稿').click()
  await expect.element(search).toHaveValue('退款')
  await button('继续新建').click()
  await expect.element(title()).toHaveValue('测试草稿恢复')
})
