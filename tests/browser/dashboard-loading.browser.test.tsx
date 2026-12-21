import { format } from 'date-fns'
import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { DashboardLoading, DashboardStartup } from '@/components/workspace/dashboard/dashboard-loading'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { scopeKey } from '@/lib/cloud/scope'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { makeProject, makeReq, makeVersion } from './dashboard-fixture'

const skeleton = () => document.querySelector('[data-skeleton-view]')

it('keeps startup private, animates the loading handoff and cancels a stale exit', async () => {
  const startup = await render(<DashboardStartup />)
  expect(skeleton()?.getAttribute('aria-hidden')).toBe('true')
  expect(startup.container.querySelector('button')).toBeNull()
  await startup.unmount()
  const key = `railmark.dashboard.view.v1:${scopeKey()}:${useTeamStore.getState().user?.id ?? 'local'}`
  localStorage.setItem(key, 'business')
  const stage = (loading: boolean) => <DashboardLoading loading={loading}><button>读取完成</button></DashboardLoading>
  const view = await render(stage(true))
  expect(skeleton()?.getAttribute('data-skeleton-view')).toBe('business')
  expect(view.container.querySelector('[aria-busy=true]')).toBeTruthy()
  const events: string[] = []
  const record = (e: AnimationEvent) => events.push(e.animationName)
  view.container.addEventListener('animationstart', record)
  await view.rerender(stage(false))
  await expect.element(page.getByRole('button', { name: '读取完成' })).toBeVisible()
  await view.rerender(stage(true))
  await expect.element(page.getByRole('status')).toHaveTextContent('正在读取工作区…')
  await view.rerender(stage(false))
  await expect.poll(skeleton).toBeNull()
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    expect(events.some(name => name.includes('retire'))).toBe(true)
    expect(events.some(name => name.includes('arrive'))).toBe(true)
  }
  await view.rerender(stage(false))
  expect(skeleton()).toBeNull()
  view.container.removeEventListener('animationstart', record)
})

it('replaces the skeleton with a retry when reading fails, then keeps the loaded view during refresh', async () => {
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  const read = vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockRejectedValueOnce(new Error('读取中断'))
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  const retry = page.getByRole('button', { name: '重试读取' })
  await expect.element(retry).toBeVisible()
  expect(skeleton()).toBeNull()
  await retry.click()
  await expect.element(page.getByRole('tab', { name: '发布排期' })).toBeVisible()
  await expect.poll(skeleton).toBeNull()
  expect(read).toHaveBeenCalledTimes(2)
  const refresh = useWorkspace.getState().reload()
  expect(skeleton()).toBeNull()
  await refresh
  expect(skeleton()).toBeNull()
})

it('centers desktop controls in the full toolbar and leaves space around the home title', async () => {
  await page.viewport(1440, 900)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await expect.element(page.getByRole('tab', { name: '发布排期' })).toBeVisible()
  await expect.poll(skeleton).toBeNull()
  const title = document.querySelector<HTMLElement>('header [aria-current=page]')!
  expect(title.textContent).toBe('版本工作台')
  expect(getComputedStyle(title).overflow).toBe('visible')
  expect(getComputedStyle(title.closest('header')!).borderBottomColor).toBe('rgba(0, 0, 0, 0)')
  const header = document.querySelector<HTMLElement>('section[aria-label=版本工作台] header')!
  const line = header.getBoundingClientRect()
  const center = (title.closest('header')!.getBoundingClientRect().bottom + line.bottom - 1) / 2
  const controls = [...header.querySelectorAll<HTMLElement>('button, [role=tab]')].filter(el => el.offsetWidth)
  expect(controls).toHaveLength(7)
  for (const el of controls) {
    const rect = el.getBoundingClientRect()
    expect(Math.abs(rect.top + rect.height / 2 - center)).toBeLessThanOrEqual(0.5)
    if (el.tagName === 'BUTTON') expect(rect.height).toBe(28)
  }
})

it('reveals the mobile target without closing the shared risk area when a group opens', async () => {
  await page.viewport(1440, 900)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  const names = ['支付与退款', '订单修复', '会员增长', 'v2.6.0-rc1 · 多仓冲突巡检与压测 · 开放接口兼容性和限流策略验证', '积分商城', '结算对账', '购物车']
  const titles = ['退款失败允许重试', '支付回调幂等校验', '订单详情展示退款进度', '补齐跨境退款失败提示']
  vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockResolvedValue({
    versions: names.map((name, i) => makeVersion({
      id: i + 1, name, sortOrder: i, health: i < 2 ? 'at_risk' : 'on_track', pinned: i === 0,
      releaseDate: i === 4 ? '' : '2026-12-' + (i < 5 ? 18 + i : 15 - i), state: i < 5 ? 'open' : 'released',
    })),
    requirements: names.slice(0, 2).flatMap((_, i) => titles.map((title, j) => makeReq({
      id: 218 + 10 * i + j, versionId: i + 1, title: i ? '订单' + title : title,
      direction: j === 2 ? '核心交易' : '支付结算', assignee: ['周宁', '林川', '陈语', '许遥'][j],
      state: ['in_review', 'in_progress', 'testing', 'todo'][j],
    }))),
    projects: [makeProject(1, 'payment-core'), makeProject(2, 'order-service')],
    lastVersionId: 1, projectGrouping: false, versionSortMode: 'custom',
  })
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await page.getByRole('tab', { name: '版本列表' }).click()
  await expect.poll(skeleton).toBeNull()
  await page.getByRole('button', { name: '收起风险区' }).click()
  const waitForLayout = () => Promise.allSettled(document.getAnimations().filter(a =>
    'transitionProperty' in a && a.transitionProperty === 'grid-template-rows').map(a => a.finished))
  await waitForLayout()
  const released = page.getByRole('button', { name: '已发布版本 2' })
  await released.hover()
  const button = released.element()
  const group = button.parentElement!
  expect(button.clientHeight).toBe(32)
  expect(getComputedStyle(group).paddingTop).toBe('6px')
  const first = page.getByRole('list', { name: '版本进度时间线' }).getByRole('button', { name: '订单修复', exact: true })
  const toggle = page.getByRole('button', { name: '展开 订单修复 需求预览' })
  const row = first.element().parentElement!
  const pad = () => {
    const box = row.getBoundingClientRect()
    const title = first.element().querySelector('[title]')!.getBoundingClientRect()
    const end = toggle.element().getBoundingClientRect()
    return [title.left - box.left, box.right - end.right]
  }
  expect(pad()).toEqual([12, 12])
  const background = () => getComputedStyle(row).backgroundColor
  const rest = background()
  await first.hover()
  await expect.poll(background).not.toBe(rest)
  await toggle.hover()
  expect(background()).not.toBe(rest)
  const header = document.querySelector('section[aria-label=版本工作台] header')!
  header.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 })
  const theme = document.documentElement.getAttribute('data-palette')
  try {
    for (const palette of ['github-light', 'mist-light', 'linear-dark', 'mist-dark']) {
      document.documentElement.dataset.palette = palette
      await Promise.allSettled(header.getAnimations({ subtree: true })
        .filter(animation => animation.timeline === document.timeline).map(animation => animation.finished))
      const card = page.getByRole('region', { name: '版本进度', exact: true }).element()
      const rail = page.getByRole('complementary', { name: '业务线进度与项目协作' }).element()
      expect(rail.getBoundingClientRect().top).toBe(card.getBoundingClientRect().top)
      const arrows = [...card.querySelectorAll('.lucide-chevron-down, .lucide-chevron-right')]
        .filter(icon => !icon.closest('[inert]') && icon.getBoundingClientRect().width)
      expect(new Set(arrows.map(icon => Math.round(icon.getBoundingClientRect().right - icon.getBoundingClientRect().width / 2))).size).toBe(1)
      const entries = card.querySelectorAll<HTMLElement>('#dashboard-ongoing button[data-version]')
      expect(entries.length).toBe(5)
      const rightEdges = new Set<number>()
      for (const entry of entries) {
        const bounds = entry.getBoundingClientRect()
        const track = entry.querySelector('[data-progress]')!.getBoundingClientRect()
        const person = entry.querySelector('[data-progress] + span')!.getBoundingClientRect()
        const arrow = entry.nextElementSibling!.getBoundingClientRect()
        expect(track.width).toBe(102)
        expect(track.right).toBeLessThan(person.left)
        expect(person.right).toBeLessThan(arrow.left)
        for (const rect of [track, person, arrow]) {
          expect(Math.abs((bounds.y + bounds.height / 2) - (rect.y + rect.height / 2))).toBeLessThanOrEqual(1)
        }
        rightEdges.add(track.right)
      }
      expect(rightEdges.size).toBe(1)
      const controls = [...header.querySelectorAll<HTMLElement>('button')].filter(el => el.offsetWidth)
      expect(controls.every(el => el.getBoundingClientRect().height === 28)).toBe(true)
      await page.screenshot({ path: `../../.vitest/review/dashboard-list-${palette}.png` })
    }
  } finally {
    if (theme) document.documentElement.dataset.palette = theme
    else document.documentElement.removeAttribute('data-palette')
  }
  await first.hover()
  await Promise.allSettled(row.getAnimations({ subtree: true }).filter(a => a.playState === 'running').map(a => a.finished))
  await page.screenshot({ path: '../../.vitest/review/dashboard-row-hover.png' })
  const ongoing = page.getByRole('button', { name: '进行中版本 5' })
  await ongoing.click()
  await waitForLayout()
  expect(button.getBoundingClientRect().top - ongoing.element().getBoundingClientRect().bottom).toBe(4)
  await page.screenshot({ path: '../../.vitest/review/dashboard-group-gap.png' })
  await page.viewport(320, 700)
  await page.getByRole('button', { name: '展开风险区' }).click()
  await waitForLayout()
  await page.getByRole('button', { name: '定位 支付与退款' }).click()
  await waitForLayout()
  await expect.element(page.getByRole('button', { name: '收起风险区' })).toHaveAttribute('aria-expanded', 'true')
  const title = page.getByRole('list', { name: '版本进度时间线' }).getByRole('button', { name: '支付与退款', exact: true })
  await expect.element(title).toHaveFocus()
  const toolbar = document.querySelector('section[aria-label=版本工作台] header')!
  const rect = title.element().getBoundingClientRect()
  expect(rect.top).toBeGreaterThanOrEqual(toolbar.getBoundingClientRect().bottom)
  expect(rect.bottom).toBeLessThan(innerHeight)
  await page.screenshot({ path: '../../.vitest/review/dashboard-location-320.png' })
})

it('shares risk visibility across tabs and selects only the clicked business card', async () => {
  await page.viewport(1440, 900)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  const versions = ['v2.5.0 · 双轨编排', 'v2.6.0-rc1 · 多仓冲突巡检与压测', 'v2.7.0 · 真机校验'].map((name, i) =>
    makeVersion({ id: i + 1, name, sortOrder: i, releaseDate: '2026-12-' + (24 + 3 * i), health: i === 1 ? 'at_risk' : 'on_track' }))
  const tasks = [
    ['后端', '增加 Runner 检测与引擎头像识别', 'todo'],
    ['后端', '支持多仓库同名特性分支批量核对', 'in_progress'],
    ['后端', '汇总分支差异', 'done'],
    ['前端', '月视图排期、拖曳改期与里程碑联动', 'in_progress'],
    ['前端', '看板底部快速添加与交付状态联动', 'in_review'],
    ['', '列表与看板状态联动校验', 'todo'],
    ['后端', '跨仓基线分支漂移检测与未推送提醒', 'backlog'],
    ['前端', '合并冲突标记', 'done'],
  ]
  vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockResolvedValue({
    versions, projects: [], lastVersionId: 1, projectGrouping: false, versionSortMode: 'custom',
    requirements: tasks.map(([direction, title, state], i) =>
      makeReq({ id: i + 1, versionId: i < 6 ? 1 : 2, direction, title, state })),
  })
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  const tab = (name: string) => page.getByRole('tab', { name })
  const risk = () => document.querySelector('[aria-controls=dashboard-risks]')?.getAttribute('aria-expanded')
  await expect.poll(risk).toBe('true')
  await tab('版本列表').click()
  expect(risk()).toBe('true')
  await page.getByRole('button', { name: '收起风险区' }).click()
  await tab('业务看板').click()
  expect(risk()).toBe('false')
  await page.getByRole('button', { name: '展开风险区' }).click()
  await tab('发布排期').click()
  expect(risk()).toBe('true')
  await tab('业务看板').click()
  const cards = () => document.querySelectorAll('article[data-active=true]')
  expect(cards()).toHaveLength(0)
  await page.getByRole('button', { name: /定位 v2.6/ }).click()
  expect(document.querySelectorAll('article[data-related=true]')).toHaveLength(2)
  const target = page.getByRole('region', { name: '后端' }).getByRole('button', { name: /v2.6.*预览版本/ })
  await target.click()
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  expect(cards()).toHaveLength(1)
  expect(cards()[0].contains(target.element())).toBe(true)
  await page.getByRole('heading', { name: '按业务线分组' }).hover()
  const prior = document.documentElement.getAttribute('data-palette')
  try {
    for (const palette of ['mist-light', 'github-light', 'mist-dark']) {
      document.documentElement.dataset.palette = palette
      const transitions = cards()[0].getAnimations().filter(a => a.playState === 'running' && 'transitionProperty' in a)
      await Promise.allSettled(transitions.map(a => a.finished))
      await page.screenshot({ path: `../../.vitest/review/dashboard-business-${palette}.png` })
    }
  } finally {
    if (prior) document.documentElement.dataset.palette = prior
    else document.documentElement.removeAttribute('data-palette')
  }
})

it('keeps the month controls and date grid in place with undated versions or no rows', async () => {
  await page.viewport(1440, 900)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  const month = format(new Date(), 'yyyy-MM')
  const scheduled = makeVersion({ id: 1, name: 'v2.6 · 支付与退款', startDate: month + '-02', releaseDate: month + '-18' })
  const unscheduled = makeVersion({ id: 2, name: 'v2.7 · 真机校验', releaseDate: '', sortOrder: 2 })
  const data = {
    versions: [scheduled, unscheduled], requirements: [], projects: [],
    lastVersionId: 1, projectGrouping: false, versionSortMode: 'custom',
  }
  vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockResolvedValue(data)
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  const chart = page.getByRole('region', { name: '版本发布排期' })
  const next = page.getByRole('button', { name: '下个月' })
  const jump = page.getByRole('button', { name: /查看 \d{4} 年 \d+ 月/ })
  const gridTop = () => chart.element().getBoundingClientRect().top
  await expect.element(chart).toBeVisible()
  await expect.poll(skeleton).toBeNull()
  await Promise.allSettled(chart.element().parentElement!.parentElement!.getAnimations().map(a => a.finished))
  const top = gridTop()
  await next.click()
  expect(gridTop()).toBe(top)
  await expect.element(jump).toBeVisible()
  await expect.element(chart.getByRole('button', { name: /真机校验/ })).toHaveAttribute('aria-pressed', 'false')
  await expect.element(page.getByRole('region', { name: '排期选中版本' })).not.toBeInTheDocument()
  await page.screenshot({ path: '../../.vitest/review/dashboard-month-undated.png' })
  await jump.click()
  await expect.element(chart.getByRole('button', { name: /支付与退款/ })).toBeVisible()
  useWorkspace.setState({ data: { ...data, versions: [scheduled] } })
  await next.click()
  await expect.element(chart.getByText('本月暂无排期')).toBeVisible()
  expect(gridTop()).toBe(top)
  await page.screenshot({ path: '../../.vitest/review/dashboard-month-empty.png' })
  await page.viewport(320, 700)
  await expect.element(jump).toBeVisible()
  expect(jump.element().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth)
  const phoneTop = gridTop()
  await jump.click()
  expect(gridTop()).toBe(phoneTop)
  await next.click()
  useWorkspace.setState({ data })
  await expect.element(chart.getByRole('button', { name: /真机校验/ })).toBeVisible()
  expect(gridTop()).toBe(phoneTop)
  await expect.element(jump).toBeVisible()
  await page.screenshot({ path: '../../.vitest/review/dashboard-month-320.png' })
})
