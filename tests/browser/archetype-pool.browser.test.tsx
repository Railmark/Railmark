import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementPool } from '@/components/workspace/pool/requirement-pool'
import { ArchetypeSettings } from '@/components/workspace/shell/archetype-settings'
import { useVersionLists } from '@/components/workspace/version/version-list-state'
import { ARCHETYPE_GLOBAL_KEY, ARCHETYPE_OVERRIDES_KEY, resetArchetypeOverrides, setGlobalArchetype } from '@/lib/page-archetype'
import type { Workspace } from '@/lib/mygo'
import { useWorkspace } from '@/lib/workspace-store'
import { makeReq, makeVersion } from './dashboard-fixture'

const versions = [
  makeVersion({ id: 1, name: 'v2.8 支付', startDate: '2026-12-04', releaseDate: '2026-12-18' }),
  makeVersion({ id: 2, name: 'v2.9 交易', startDate: '2026-12-10', releaseDate: '2026-12-24' }),
]
const requirements = [
  makeReq({
    id: 1,
    key: 'RM-1',
    title: '退款超时幂等补偿',
    priority: 'urgent',
    background: '网关超时后需支持自动重试与资金核对。',
    acceptance: '重试不超过 3 次。重复回调不重复入账。',
    versionId: 0,
    plannedDate: '2026-12-16',
  }),
  makeReq({
    id: 2,
    key: 'RM-2',
    title: '渠道筛选与导出',
    priority: 'medium',
    background: '运营按渠道维度快速过滤并导出结果。',
    versionId: 0,
    plannedDate: '2026-12-18',
  }),
]
const data: Workspace = {
  versions,
  requirements,
  projects: [],
  projectGrouping: false,
  versionSortMode: 'manual',
  lastVersionId: 0,
  planning: { revision: 3, lines: [], assignments: [], handoffs: [], goals: [] },
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

beforeEach(async ({ onTestFinished }) => {
  const original = useWorkspace.getState()
  const lists = useVersionLists.getState()
  localStorage.removeItem(ARCHETYPE_GLOBAL_KEY)
  localStorage.removeItem(ARCHETYPE_OVERRIDES_KEY)
  setGlobalArchetype('studio')
  resetArchetypeOverrides()
  useVersionLists.setState({ filters: {}, openRows: {} })
  useWorkspace.setState({ data, error: '', view: 'version', versionId: 0 })
  await page.viewport(1440, 900)
  onTestFinished(() => {
    localStorage.removeItem(ARCHETYPE_GLOBAL_KEY)
    localStorage.removeItem(ARCHETYPE_OVERRIDES_KEY)
    setGlobalArchetype('studio')
    resetArchetypeOverrides()
    useWorkspace.setState(original)
    useVersionLists.setState(lists)
  })
})

test('切换全局母版与按模块例外覆盖，实时切换 P1 同底工作台与 R3 文档优先浮动岛', async () => {
  await render(
    <div className="flex h-dvh flex-col gap-3 p-3">
      <ArchetypeSettings />
      <div className="min-h-0 flex-1">
        <RequirementPool data={data} onOpen={vi.fn()} />
      </div>
    </div>,
  )

  // Default: Studio (P1) with seamless split + companion island
  expect(document.querySelector('[data-seamless="true"]')).not.toBeNull()
  await expect.element(page.getByRole('complementary', { name: '规划与排期' })).toBeVisible()

  // Switch global archetype to Floating Island (R3 doc-first)
  await page.getByRole('radio', { name: /全景浮动岛/ }).click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
  await expect.element(page.getByText('网关超时后需支持自动重试与资金核对。')).toBeVisible()
  expect(document.querySelector('[data-seamless="true"]')).toBeNull()

  // Collapse and expand the 240px R3 queue index
  await button('收起左侧列表').click()
  await expect.element(page.getByRole('complementary', { name: '需求队列' })).not.toBeInTheDocument()
  await button('展开左侧列表').click()
  await expect.element(page.getByRole('complementary', { name: '需求队列' })).toBeVisible()

  // Per-module override for pool back to Studio
  await button('按页面例外微调').click()
  const poolGroup = page.getByRole('radiogroup', { name: '需求池 视图母版' })
  await poolGroup.getByRole('radio', { name: '工作台' }).click()
  await expect.element(page.getByText('1 个模块已覆盖')).toBeVisible()
  expect(document.querySelector('[data-seamless="true"]')).not.toBeNull()
  await expect.element(page.getByRole('complementary', { name: '规划与排期' })).toBeVisible()

  // Reset overrides returns pool to global Island
  await button('全部恢复跟随').click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
})

test('Island 模式下点击批量调整切换为可排序 HeroUI Table，勾选联动右侧 PoolPlanner', async () => {
  setGlobalArchetype('island')
  await render(
    <div className="h-dvh">
      <RequirementPool data={data} onOpen={vi.fn()} />
    </div>,
  )

  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
  await button('批量调整').click()

  const grid = page.getByRole('grid', { name: '批量调整需求表' })
  await expect.element(grid).toBeVisible()

  // Sort by requirement key/title column
  const titleHeader = grid.getByRole('columnheader', { name: '需求' })
  await titleHeader.click()
  await expect.element(titleHeader).toHaveAttribute('aria-sort', 'ascending')
  await titleHeader.click()
  await expect.element(titleHeader).toHaveAttribute('aria-sort', 'descending')

  // Select RM-1 checkbox and verify sync to right FloatingInspectorTray PoolPlanner
  const cb = grid.getByRole('row', { name: /RM-1/ }).getByRole('checkbox')
  ;(cb.element() as HTMLInputElement).focus()
  await userEvent.keyboard(' ')
  await expect.element(page.getByText('已选择 1 条 · 共 2 条')).toBeVisible()
  await expect.element(page.getByText(/1 条主需求 · 0 条子任务/)).toBeVisible()

  // Exit batch mode returns cleanly to R3 Spec Reading Island
  await button('退出批量调整').click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
})
