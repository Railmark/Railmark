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
  makeReq({ id: 1, key: 'RM-1', title: '退款超时幂等补偿', priority: 'urgent', background: '网关超时后需支持自动重试与资金核对。', acceptance: '重试不超过 3 次。重复回调不重复入账。', versionId: 0, plannedDate: '2026-12-16' }),
  makeReq({ id: 2, key: 'RM-2', title: '渠道筛选与导出', priority: 'medium', background: '运营按渠道维度快速过滤并导出结果。', versionId: 0, plannedDate: '2026-12-18' }),
]
const data: Workspace = {
  versions, requirements, projects: [], projectGrouping: false, versionSortMode: 'manual', lastVersionId: 0,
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

test('默认全局母版为全景浮动岛，且支持实时切换 P1 同底工作台与按模块例外覆盖', async () => {
  localStorage.removeItem(ARCHETYPE_GLOBAL_KEY)
  await render(
    <div className="flex h-dvh flex-col gap-3 p-3">
      <ArchetypeSettings />
      <div className="min-h-0 flex-1">
        <RequirementPool data={data} onOpen={vi.fn()} />
      </div>
    </div>,
  )

  // Unset global archetype defaults to Floating Island (R3)
  await expect.element(page.getByRole('radio', { name: /全景浮动岛/ })).toBeChecked()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()

  // Switch to Studio: keeps the paper wide until the version chip is opened.
  setGlobalArchetype('studio')
  await expect.poll(() => document.querySelector('[data-seamless="true"]')).not.toBeNull()
  await button('安排版本 · 未入版').click()
  await expect.element(button(/^选择 v2.8/)).toBeVisible()
  await userEvent.keyboard('{Escape}')

  // Switch global archetype to Floating Island (R3 doc-first)
  await page.getByRole('radio', { name: /全景浮动岛/ }).click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
  await expect.element(page.getByText('网关超时后需支持自动重试与资金核对。')).toBeVisible()
  expect(document.querySelector('[data-seamless="true"]')).toBeNull()

  // Collapse and expand the R3 queue index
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
  await expect.element(button('安排版本 · 未入版')).toBeVisible()

  // Reset overrides returns pool to global Island
  await button('全部恢复跟随').click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
})

test.each(['studio', 'island'] as const)('%s 审阅保留四段旧正文和子任务，编辑取消后仍在同一需求', async mode => {
  setGlobalArchetype(mode)
  const issue = { ...requirements[0], implementation: '按退款号去重', scope: '支付网关' }
  const child = makeReq({ id: 3, parentId: issue.id, versionId: 0, title: '测试重复回调', state: 'done' })
  const snapshot = { ...data, requirements: [issue, child] }
  useWorkspace.setState({ data: snapshot })
  await render(<div className="h-dvh"><RequirementPool data={snapshot} onOpen={vi.fn()} /></div>)
  const reader = page.getByRole('region', { name: '需求审阅' })
  for (const text of [issue.background, issue.implementation, issue.scope, issue.acceptance]) {
    await expect.element(reader.getByText(text, { exact: true })).toBeVisible()
  }
  await expect.element(reader.getByRole('progressbar', { name: '子任务完成 1 / 1' })).toHaveAttribute('value', '1')
  await expect.element(reader.getByRole('button', { name: '新建子任务' })).toBeVisible()
  if (mode === 'studio') {
    await reader.getByRole('button', { name: '编辑', exact: true }).click()
    await expect.element(reader.getByRole('textbox', { name: '需求正文' })).toBeVisible()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    await expect.element(reader.getByRole('textbox', { name: '需求正文' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.element(reader.getByRole('heading', { name: issue.title })).toBeVisible()
  } else {
    await expect.element(reader.getByRole('button', { name: '编辑', exact: true })).not.toBeInTheDocument()
    await expect.element(reader.getByText('属性即改即存')).not.toBeInTheDocument()
    const rail = page.getByRole('complementary', { name: '属性与排期' })
    expect(rail.element().querySelector('[aria-label="收起属性与排期"]')).toBeNull()
    await reader.getByRole('button', { name: '收起属性与排期' }).click()
    await expect.element(reader.getByRole('button', { name: '展开属性与排期' })).toBeVisible()
    await reader.getByRole('button', { name: '展开属性与排期' }).click()
    await expect.element(reader.getByRole('textbox', { name: '需求正文' })).toBeVisible()
    await reader.getByRole('button', { name: '编辑需求标题', exact: true }).click()
    const titleInput = reader.getByRole('textbox', { name: '需求标题' })
    await expect.element(titleInput).toBeVisible()
    await titleInput.fill('临时标题')
    await userEvent.keyboard('{Escape}')
    await expect.element(titleInput).not.toBeInTheDocument()
    await expect.element(reader.getByRole('heading', { name: issue.title })).toBeVisible()
  }
})

test('Island 模式下点击批量调整切换为可排序 HeroUI Table，勾选联动右侧 PoolPlanner', async () => {
  setGlobalArchetype('island')
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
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
  await expect.element(page.getByRole('list', { name: '当前值' }).getByText('RM-1')).toBeVisible()

  // Exit batch mode returns cleanly to R3 Spec Reading Island
  await button('退出批量调整').click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
})

test.each(['studio', 'island'] as const)('%s 搜索无结果时保留输入，Esc 仅移走焦点', async mode => {
  setGlobalArchetype(mode)
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  const search = page.getByRole('textbox', { name: '搜索需求池' })
  const input = search.element()
  await search.fill('no match here')
  await expect.element(page.getByText('没有符合条件的需求')).toBeVisible()
  await expect.element(button('查看全部需求')).toBeVisible()
  expect(search.element()).toBe(input)
  await expect.element(search).toHaveFocus()
  await search.fill('退款')
  await userEvent.keyboard('{Escape}')
  await expect.element(search).toBeVisible()
  await expect.element(search).not.toHaveFocus()
  await expect.element(button('更多筛选与分组')).toBeVisible()
  await expect.element(search).toHaveValue('退款')
  await button('清空搜索').click()
  await expect.element(search).toHaveValue('')
  await expect.element(search).toHaveFocus()
})

test.each(['studio', 'island'] as const)('%s 排序图标在悬停前后与按钮中心对齐', async mode => {
  setGlobalArchetype(mode)
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  const trigger = button('排序')
  const check = () => {
    const bounds = trigger.element().getBoundingClientRect()
    const icon = trigger.element().querySelector('svg')!.getBoundingClientRect()
    expect(Math.abs(icon.x + icon.width / 2 - bounds.x - bounds.width / 2)).toBeLessThan(1)
    expect(Math.abs(icon.y + icon.height / 2 - bounds.y - bounds.height / 2)).toBeLessThan(1)
  }
  for (const hover of [false, true]) { if (hover) await trigger.hover(); check() }
})

test.each(['studio', 'island'] as const)('%s 叠加搜索、版本和业务线后，可逐项移除条件并恢复对应需求', async mode => {
  setGlobalArchetype(mode)
  const filteredData = {
    ...data,
    requirements: [
      { ...requirements[0], direction: '支付' },
      makeReq({ id: 2, versionId: 0, direction: '交易', title: '退款通知' }),
      makeReq({ id: 3, versionId: 1, direction: '支付', title: '退款明细' }),
      makeReq({ id: 4, versionId: 0, direction: '支付', title: '收款明细' }),
    ],
  }
  await render(<div className="h-dvh"><RequirementPool data={filteredData} onOpen={vi.fn()} /></div>)
  const search = page.getByRole('textbox', { name: '搜索需求池' })
  const more = button('更多筛选与分组')
  const rowCount = () => document.querySelectorAll('[id^="requirement-link-"]').length
  await search.fill('退款')
  await expect.poll(rowCount).toBe(3)
  await more.click()
  await expect.element(button(/按业务线筛选/)).toBeVisible()
  await button(/按版本筛选/).click()
  await page.getByRole('option', { name: '未入版' }).click()
  await expect.poll(rowCount).toBe(2)
  await button(/按业务线筛选/).click()
  await page.getByRole('option', { name: '支付', exact: true }).click()
  await expect.poll(rowCount).toBe(1)
  await button('完成').click()
  await expect.element(button(/审阅 RM-1 /)).toBeVisible()

  await button('清空搜索').click()
  await expect.poll(rowCount).toBe(2)
  await expect.element(button(/审阅 RM-4 /)).toBeVisible()
  await button('移除筛选：未入版').click()
  await expect.poll(rowCount).toBe(3)
  await expect.element(button(/审阅 RM-3 /)).toBeVisible()
  await button('移除筛选：支付').click()
  await expect.poll(rowCount).toBe(4)
})

test.each(['studio', 'island'] as const)('%s 长队列悬停时滑块与行间距稳定，清空检索保留正在审阅的需求', async mode => {
  setGlobalArchetype(mode)
  const longData = {
    ...data,
    requirements: Array.from({ length: 40 }, (_, index) =>
      makeReq({ id: index + 1, versionId: 0, title: `需求 ${index + 1}` })),
  }
  await render(<div className="h-dvh"><RequirementPool data={longData} onOpen={vi.fn()} /></div>)
  const island = mode === 'island'
  const queue = page.getByRole(island ? 'complementary' : 'region', { name: '需求队列' })
  const row = queue.getByRole('button', { name: /审阅 RM-1 / })
  await expect.element(row).toHaveAttribute('aria-current', 'true')
  const viewport = (island ? queue.element().querySelector('[data-scroll-viewport]') : queue.element()) as HTMLElement
  const track = viewport.parentElement!.querySelector<HTMLElement>('[data-slot="scroll-area-scrollbar"]')!
  const thumb = track.querySelector<HTMLElement>('[data-slot="scroll-area-thumb"]')!
  await expect.poll(() => track.dataset.overflow).toBe('true')
  await userEvent.hover(document.body)
  await expect.poll(() => getComputedStyle(track).opacity).toBe('0')
  const surface = island ? row.element() : row.element().parentElement!
  const before = surface.getBoundingClientRect()
  await row.hover()
  await expect.poll(() => getComputedStyle(track).opacity).toBe('1')
  const after = surface.getBoundingClientRect()
  const slider = thumb.getBoundingClientRect()
  if (island) expect(after.width).toBeCloseTo(249)
  expect(after.left).toBeCloseTo(before.left)
  expect(after.right).toBeCloseTo(before.right)
  expect(slider.width).toBeCloseTo(2.5)
  expect(slider.left - after.right).toBeCloseTo(6.25)
  const edge = island ? page.getByRole('region', { name: '需求审阅' }).element() : document.querySelector('[data-slot="resizable-handle"]')!
  // Studio reserves a 1px tray border between the scroll viewport and the resize handle.
  expect(edge.getBoundingClientRect().left - slider.right).toBeCloseTo(island ? 6.25 : 3.25 + 1, 1)
  expect(parseFloat(getComputedStyle(thumb, '::before').width)).toBeCloseTo(island ? 12 : 9)
  const center = slider.left + slider.width / 2
  const y = slider.top + 12
  expect(document.elementFromPoint(center - 3, y)).toBe(thumb)
  if (!island) expect(document.elementFromPoint(center + 8, y)).toBe(edge)
  thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: center, clientY: y }))
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: center, clientY: y + 80 }))
  window.dispatchEvent(new PointerEvent('pointerup', { clientX: center, clientY: y + 80 }))
  await expect.poll(() => viewport.scrollTop).toBeGreaterThan(80)
  await new Promise(resolve => requestAnimationFrame(resolve))

  await page.getByRole('textbox', { name: '搜索需求池' }).fill('RM-40')
  await expect.poll(() => track.dataset.overflow).toBe('false')
  await button(/审阅 RM-40 /).hover()
  await expect.poll(() => getComputedStyle(track).opacity).toBe('0')
  await button('清空搜索').click()
  const retained = button(/审阅 RM-40 /)
  await expect.element(retained).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => retained.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom + 1)
})

test('窄浮岛切换队列和审阅区，返回时保留选中需求', async () => {
  setGlobalArchetype('island')
  await page.viewport(540, 650)
  await render(<div className="h-dvh"><RequirementPool data={data} onOpen={vi.fn()} /></div>)
  const row = button(/审阅 RM-2/)
  await row.click()
  await expect.element(page.getByRole('complementary', { name: '属性与排期' })).toBeVisible()
  await expect.element(page.getByText('运营按渠道维度快速过滤并导出结果。')).toBeVisible()
  await button('返回队列').click()
  await expect.element(row).toHaveAttribute('aria-current', 'true')
})
