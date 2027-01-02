import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { useVersionLists } from '@/components/workspace/version/version-list-state'
import { resetArchetypeOverrides, setGlobalArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { prepare } from '@/lib/planning/workspace'
import { makeReq, makeVersion } from './dashboard-fixture'

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

beforeEach(async ({ onTestFinished }) => {
  const store = useWorkspace.getState()
  const lists = useVersionLists.getState()
  sessionStorage.clear()
  resetArchetypeOverrides()
  useVersionLists.setState({ filters: {} })
  await page.viewport(1470, 922)
  onTestFinished(() => {
    setGlobalArchetype('studio')
    useWorkspace.setState(store)
    useVersionLists.setState(lists)
  })
})

test.each(['studio', 'island'] as const)('%s 全选和取消当前结果均保留筛选外选择，提交完整范围', async mode => {
  setGlobalArchetype(mode)
  const plan = vi.fn().mockResolvedValue(undefined)
  const data = prepare({
    projects: [], projectGrouping: false, lastVersionId: 0, versionSortMode: 'manual', versions: [],
    requirements: [
      makeReq({ id: 19, key: 'PAY-19', versionId: 0, title: '退款进度', direction: '资金结算' }),
      makeReq({ id: 20, key: 'DSP-20', versionId: 0, title: '天气保护', direction: '运力调度' }),
      makeReq({ id: 21, key: 'OPS-21', versionId: 0, title: '门店筛选', direction: '门店运营' }),
    ],
  })
  useWorkspace.setState({ data, plan })
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  await button('批量调整').click()
  const checkbox = mode === 'studio' ? page.getByRole('checkbox', { name: '选择 PAY-19' })
    : page.getByRole('row', { name: /PAY-19/ }).getByRole('checkbox')
  ;(checkbox.element() as HTMLInputElement).focus()
  await userEvent.keyboard(' ')
  await page.getByRole('textbox', { name: '搜索需求池' }).fill('DSP-20')
  const count = (n: number) => page.getByText(`当前结果已选 ${n} 条` + (mode === 'island' ? ' · 共 1 条' : ''), { exact: true })
  await expect.element(page.getByText('已选 1 条，含筛选外 1 条')).toBeVisible()
  await expect.element(count(0)).toBeVisible()
  await button('全选当前结果').click()
  await expect.element(page.getByText('已选 2 条，含筛选外 1 条')).toBeVisible()
  await expect.element(count(1)).toBeVisible()
  await button('取消全选当前结果').click()
  await expect.element(page.getByText('已选 1 条，含筛选外 1 条')).toBeVisible()
  await expect.element(count(0)).toBeVisible()
  if (mode === 'island') {
    const header = page.getByRole('columnheader').first().getByRole('checkbox')
    ;(header.element() as HTMLInputElement).focus()
    await userEvent.keyboard(' ')
  } else await button('全选当前结果').click()
  await page.getByRole('tab', { name: '业务线' }).click()
  await button(/目标业务线/).click()
  await page.getByRole('option', { name: '门店运营' }).click()
  await expect.element(page.getByText('原值不同，无法一键撤销。')).toBeVisible()
  await button('确认调整 2 条').click()
  expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [19, 20], businessLineId: 3 }, 0)
})

test.each(['studio', 'island'] as const)('%s 已完成子任务保留计划日，选中后才随版本改期', async mode => {
  setGlobalArchetype(mode)
  const plan = vi.fn().mockResolvedValue(undefined)
  const data = prepare({
    projects: [], projectGrouping: false, lastVersionId: 0, versionSortMode: 'manual',
    versions: [makeVersion({ id: 2, name: 'v2.9', startDate: '2026-12-29', releaseDate: '2027-01-11' })],
    requirements: [
      makeReq({ id: 21, versionId: 0, title: '门店筛选' }),
      makeReq({ id: 31, parentId: 21, versionId: 0, state: 'done', title: '筛选条件', plannedDate: '2026-12-21' }),
      makeReq({ id: 32, parentId: 21, versionId: 0, title: '组合测试', plannedDate: '2026-12-22' }),
    ],
  })
  useWorkspace.setState({ data, plan })
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  if (mode === 'studio') await button('安排版本 · 未入版').click()
  else await button(/审阅 .*门店筛选/).click()
  await button('移到最近边界').click()
  const preview = page.getByRole('list', { name: '调整明细' })
  await expect.element(page.getByText('将改动 2 条子任务，含 1 条已完成')).toBeVisible()
  await expect.element(preview.getByText('2026-12-21 · 保留原日期', { exact: true })).toBeVisible()
  await expect.element(preview.getByText('2026-12-22 → 2026-12-29', { exact: true })).toBeVisible()
  const done = page.getByRole('checkbox', { name: /同时调整 1 条已完成子任务/ })
  ;(done.element() as HTMLInputElement).focus()
  await userEvent.keyboard(' ')
  await expect.element(preview.getByText('2026-12-21 → 2026-12-29', { exact: true })).toBeVisible()
  await button(/^移入 v2.9/).click()
  expect(plan).toHaveBeenCalledWith(expect.objectContaining({ ids: [21], versionId: 2,
    scheduleById: { 31: expect.objectContaining({ plannedDate: '2026-12-29' }),
      32: expect.objectContaining({ plannedDate: '2026-12-29' }) } }), 0)
})

test.each(['studio', 'island'] as const)('%s 已选两条但仅一条变更，标记筛选外且提交忽略未变更项', async mode => {
  setGlobalArchetype(mode)
  const plan = vi.fn().mockResolvedValue(undefined)
  const data = prepare({
    projects: [], projectGrouping: false, lastVersionId: 0, versionSortMode: 'manual',
    versions: [makeVersion({ id: 1, name: 'v2.8 支付' })],
    requirements: [
      makeReq({ id: 19, key: 'PAY-19', versionId: 0, title: '退款进度' }),
      makeReq({ id: 1, key: 'PAY-1', versionId: 1, title: '自动重试' }),
    ],
  })
  useWorkspace.setState({ data, plan })
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  await button('批量调整').click()
  await button('全选当前结果').click()
  await button(/^选择 v2.8/).click()
  await expect.element(page.getByRole('list', { name: '将调整' }).getByText('PAY-19', { exact: true })).toBeVisible()
  await expect.element(page.getByRole('list', { name: '保持不变' }).getByText('PAY-1', { exact: true })).toBeVisible()
  await expect.element(button('将 1 条移入 v2.8')).toBeEnabled()
  await page.getByRole('textbox', { name: '搜索需求池' }).fill('自动重试')
  await button('取消选择筛选外的 1 条').click()
  await expect.element(button('确认调整')).toBeDisabled()
  await button('清空搜索').click()
  await button('全选当前结果').click()
  await button('将 1 条移入 v2.8').click()
  expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [19], versionId: 1 }, 0)
  await expect.element(page.getByText('已将 PAY-19 安排至 v2.8 支付')).toBeVisible()
})

test('取消全选同时移除手动勾选的子任务，保留筛选外需求', async () => {
  setGlobalArchetype('studio')
  const data = prepare({
    projects: [], projectGrouping: false, lastVersionId: 0, versionSortMode: 'manual', versions: [],
    requirements: [
      makeReq({ id: 1, key: 'PAY-1', versionId: 0, title: '主需求' }),
      makeReq({ id: 2, key: 'PAY-2', versionId: 0, parentId: 1, title: '子任务' }),
      makeReq({ id: 3, key: 'PAY-3', versionId: 0, title: '另一条' }),
    ],
  })
  useWorkspace.setState({ data })
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  await button('批量调整').click()
  await button(/切换选择 PAY-3/).click()
  const child = page.getByRole('checkbox', { name: '选择 PAY-2' })
  ;(child.element() as HTMLInputElement).focus()
  await userEvent.keyboard(' ')
  await page.getByRole('textbox', { name: '搜索需求池' }).fill('PAY-1')
  await button('全选当前结果').click()
  await button('取消全选当前结果').click()
  await expect.element(child).not.toBeChecked()
  await expect.element(page.getByText('已选 1 条，含筛选外 1 条')).toBeVisible()
})
