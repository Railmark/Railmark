import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementCalendar } from '@/components/workspace/requirement/requirement-calendar'
import { appLocale, setAppLocale } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import type { Requirement, Version } from '@/lib/mygo'

const version: Version = {
  id: 2, name: 'V1', startDate: '2026-12-01', releaseDate: '2026-12-25',
  description: '', state: 'open', sortOrder: 1, health: 'on_track', pinned: false,
}
const task: Requirement = {
  id: 1, key: 'RM-1', title: '退款失败允许重试', updatedAt: '2026-12-16T08:00:00+08:00',
  versionId: 2, parentId: 0, category: 'business', direction: '支付', priority: 'medium',
  background: '', scope: '', implementation: '', acceptance: '', sourceUrl: '', latestLog: '',
  labels: [], assignee: '', squadId: 0, workflowId: 0, state: 'todo', sortOrder: 1, projects: [],
}

test('需求池月历按容器宽度收起排期栏，切换语言同步更新主日历、周标题和排期栏', async ({ onTestFinished }) => {
  await page.viewport(1280, 800)
  const initial = appLocale
  onTestFinished(() => setAppLocale(initial))
  const requirements = [{ ...task, key: 'OPS-31', plannedDate: '2026-12-04' }]
  await render(<div style={{ width: 754 }}>
    <RequirementCalendar autoCollapseDock versions={[version]} requirements={requirements} checks={{}} onOpen={vi.fn()} />
  </div>)
  const dock = page.getByRole('button', { name: '排期栏' })
  await expect.element(dock).toHaveAttribute('aria-expanded', 'false')
  const key = page.getByText('OPS-31', { exact: true })
  await expect.element(key).toBeVisible()
  await dock.click()
  await expect.element(dock).toHaveAttribute('aria-expanded', 'true')
  expect(key.element().scrollWidth).toBeLessThanOrEqual(key.element().clientWidth)

  setAppLocale('en-US')
  await expect.element(page.getByRole('heading', { name: 'December 2026' })).toBeVisible()
  const side = page.getByRole('complementary', { name: 'Schedule dock' })
  await expect.element(side.getByText('December 2026')).toBeVisible()
  await expect.element(side.getByText('Mo', { exact: true })).toBeVisible()
  expect(document.querySelector('[role="columnheader"]')?.textContent).toContain('Mon')
  await page.getByRole('tab', { name: 'Week' }).click()
  const tuesday = page.getByRole('columnheader', { name: 'December 1, 2026' })
  await expect.element(tuesday.getByText('Tue', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Day' }).click()
  await expect.element(page.getByRole('heading', { name: 'December 1, 2026' })).toBeVisible()
  setAppLocale('zh-CN')
  await expect.element(page.getByRole('heading', { name: '2026年12月1日' })).toBeVisible()
})

test('日历只使用计划日，未定日期的需求可以直接打开，旧缓存不会自动排期', async () => {
  await page.viewport(1280, 800)
  localStorage.setItem('railmark.req_schedule.v1', '{"1":"2026-12-02","2":"2026-12-04"}')
  const onOpen = vi.fn()
  const tasks = [task, { ...task, id: 2, key: 'RM-2', title: '查账', plannedDate: '2026-12-20' }]
  await render(<RequirementCalendar version={version} requirements={tasks} checks={{}} onOpen={onOpen} />)
  await expect.element(page.getByText('查账')).toBeVisible()
  expect(document.body.textContent).toContain('未定日期')
  expect(document.querySelectorAll('[data-planned-date]')).toHaveLength(1)
  expect(document.querySelector('[data-planned-date="2026-12-20"]')?.textContent).toContain('查账')
  await page.getByText(task.title).click()
  expect(onOpen).toHaveBeenCalledWith(task)
})

test('从旧日历认领日期需要显式确认，已有计划日不导入', async () => {
  localStorage.setItem('railmark.req_schedule.v1', '{"1":"2026-12-02","2":"2026-12-04"}')
  const tasks = [task, { ...task, id: 2, key: 'RM-2', title: '查账', plannedDate: '2026-12-20' }]
  const previous = useWorkspace.getState()
  const plan = vi.fn().mockResolvedValue(undefined)
  try {
    useWorkspace.setState({ plan, data: {
      versions: [version], requirements: tasks, projects: [], projectGrouping: false, lastVersionId: 2,
      versionSortMode: 'manual', planning: { revision: 4, lines: [], goals: [], assignments: [], handoffs: [] },
    } })
    await render(<RequirementCalendar version={version} requirements={tasks} checks={{}} onOpen={vi.fn()} />)
    expect(document.body.textContent).toContain('核对旧日历')
    await page.getByRole('button', { name: /核对旧日历/ }).click()
    expect(document.body.textContent).toContain('2026-12-02')
    expect(document.body.textContent).not.toContain('2026-12-04')
    expect(plan).not.toHaveBeenCalled()
    await page.getByRole('button', { name: '确认认领 RM-1' }).click()
    await expect.poll(() => plan.mock.calls.length).toBe(1)
    expect(plan).toHaveBeenCalledWith({ kind: 'batch', ids: [1], plannedDate: '2026-12-02' }, 4)
    await expect.element(page.getByRole('button', { name: /核对旧日历/ })).not.toBeInTheDocument()
  } finally {
    useWorkspace.setState(previous)
  }
})

test('窄屏按日列出当月日程，切换月份后仍可打开对应需求', async () => {
  await page.viewport(390, 844)
  const onOpen = vi.fn()
  const requirements = [{ ...task, plannedDate: '2027-01-02' }]
  await render(<RequirementCalendar version={version} requirements={requirements} checks={{}} onOpen={onOpen} />)
  expect(document.querySelector('[aria-label="当月日程"]')).not.toBeNull()
  await expect.element(page.getByText('V1 发版日')).toBeVisible()
  await page.getByRole('button', { name: '下一月' }).click()
  await page.getByText(task.title).click()
  expect(onOpen).toHaveBeenCalledWith(requirements[0])
  expect(document.body.scrollWidth).toBeLessThanOrEqual(390)
})

test('拖动计划日写入失败时还原日历位置', async () => {
  await page.viewport(1280, 800)
  const previous = useWorkspace.getState()
  const plan = vi.fn().mockRejectedValue(new Error('计划日保存失败'))
  try {
    useWorkspace.setState({ plan, data: {
      versions: [version], requirements: [task], projects: [], projectGrouping: false, lastVersionId: 2,
      versionSortMode: 'manual', planning: { revision: 4, lines: [], goals: [], assignments: [], handoffs: [] },
    } })
    const requirements = [{ ...task, plannedDate: '2026-12-12' }]
    await render(<RequirementCalendar version={version} requirements={requirements} checks={{}} onOpen={vi.fn()} />)
    const target = document.querySelector('[data-date="2026-12-14"]')!
    await userEvent.dragAndDrop(page.getByText(task.title), target)
    await expect.element(page.getByText('计划日保存失败')).toBeVisible()
    expect(plan).toHaveBeenCalledWith(expect.objectContaining({ ids: [1], plannedDate: '2026-12-14' }), expect.any(Number))
    expect(document.querySelector('[data-planned-date="2026-12-12"]')?.textContent).toContain(task.title)
  } finally {
    useWorkspace.setState(previous)
  }
})

test('超长日程与排期栏卡片悬停显示 HeroUI Tooltip，短文本不弹浮层且无原生 title', async () => {
  await page.viewport(1280, 800)
  const onOpen = vi.fn()
  const longScheduled = {
    ...task, id: 3, key: 'RM-3', plannedDate: '2026-12-21',
    title: '跨区域清结算网关超时重试与对账流水自动补偿幂等校验机制重构方案',
  }
  const longUnscheduled = {
    ...task, id: 4, key: 'RM-4',
    title: '多币种商户结算账单导出中心支持按业务线分片异步生成与对象存储签名下载通知',
  }
  const shortScheduled = { ...task, id: 2, key: 'RM-2', title: '查账', plannedDate: '2026-12-20' }
  await render(<RequirementCalendar version={version} requirements={[shortScheduled, longScheduled, longUnscheduled]} checks={{}} onOpen={onOpen} />)

  await expect.element(page.getByText('查账')).toBeVisible()
  expect(document.querySelectorAll('[title]')).toHaveLength(0)

  await page.getByText('查账').hover()
  await new Promise(resolve => setTimeout(resolve, 300))
  expect(document.querySelector('[data-slot="tooltip-content"]')).toBeNull()

  const truncatedPill = page.getByText(longScheduled.title)
  await truncatedPill.hover()
  await expect.poll(() => document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? '').toContain(longScheduled.title)

  const truncatedDock = page.getByText(longUnscheduled.title)
  await truncatedDock.hover()
  await expect.poll(() => document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? '').toContain(longUnscheduled.title)

  await truncatedPill.click()
  expect(onOpen).toHaveBeenCalledWith(longScheduled)
})
