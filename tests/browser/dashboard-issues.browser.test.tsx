import { expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { makeReq, makeVersion } from './dashboard-fixture'

async function setup() {
  await page.viewport(2347, 1127)
  useTeamStore.setState({ initialized: false })
  useWorkspace.setState(useWorkspace.getInitialState())
  const titles = ['支付与退款', '订单修复', '会员增长', '开放接口', '积分商城']
  const tasks = ['展示退款状态', '校验回调签名', '优化首单结算体验', '增加进度记录', '跨渠道对账', '补充退款原因']
  const versions = titles.map((name, i) => makeVersion({
    id: i + 1, name, sortOrder: i, health: 'at_risk', releaseDate: '2026-12-' + (18 + i),
  }))
  const requirements = [4, 3, 5, 6, 1].flatMap((n, i) =>
    [...tasks.slice(0, n), '已完成样例', '已取消样例'].map((title, j) =>
      makeReq({ id: i * 10 + j + 1, title, versionId: i + 1, direction: '核心交易', assignee: '陈语',
        state: j === n ? 'done' : j > n ? 'canceled' : 'testing' })))
  vi.spyOn(WorkspaceAdapter, 'loadWorkspace').mockResolvedValue({
    versions, requirements, lastVersionId: 1, projects: [], versionSortMode: 'custom', projectGrouping: false,
  })
  await render(<div className="h-dvh"><WorkspaceApp /></div>)
  await page.getByRole('tab', { name: '版本列表' }).click()
  await expect.poll(() => document.querySelector('[data-skeleton-view]')).toBeNull()
  return page.getByRole('region', { name: '需关注的版本' })
}

it('aligns tab text and indicator with the dashboard headings through hover and keyboard changes', async () => {
  const risks = await setup()
  const title = document.querySelector('header [aria-current=page]')!
  const heading = risks.getByRole('heading', { name: '需关注的版本' }).element()
  const list = page.getByRole('tab', { name: '版本列表' })
  const textRect = (el: Element) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    return range.getBoundingClientRect()
  }
  const checkUnderline = async (name: string) => {
    const tab = page.getByRole('tab', { name })
    await expect.element(tab).toHaveAttribute('aria-selected', 'true')
    const indicator = tab.element().querySelector('[data-slot=tabs-indicator]')
    if (indicator && getComputedStyle(indicator).display !== 'none') {
      const label = textRect(tab.element().querySelector('span')!)
      await expect.poll(() => {
        const line = indicator.getBoundingClientRect()
        return Math.max(Math.abs(line.left - label.left), Math.abs(line.right - label.right))
      }).toBeLessThan(1)
    } else {
      await expect.poll(() => getComputedStyle(tab.element()).backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
    }
  }
  await list.hover()
  const left = textRect(heading).left
  expect(Math.abs(textRect(title).left - left)).toBeLessThan(1)
  expect(textRect(list.element().querySelector('span')!).left).toBeGreaterThan(textRect(title).right)
  await checkUnderline('版本列表')
  await list.click()
  await userEvent.keyboard('{ArrowRight}')
  await checkUnderline('发布排期')
  await userEvent.keyboard('{ArrowRight}')
  await checkUnderline('业务看板')
  await page.viewport(320, 700)
  await list.click()
  await checkUnderline('版本列表')
})

it('opens distinct pending and full lists without changing the expanded version or losing keyboard focus', async () => {
  const risks = await setup()
  const progress = page.getByRole('region', { name: '版本进度', exact: true })
  const next = risks.getByRole('button', { name: '下一组风险' })
  await expect.element(risks.getByRole('button', { name: /查看全部/ })).not.toBeInTheDocument()
  await next.click()
  const trigger = risks.getByRole('button', { name: /查看全部 5 项未完成需求/ })
  const bg = () => getComputedStyle(trigger.element()).backgroundColor
  const rest = bg()
  await trigger.hover()
  await expect.poll(bg).not.toBe(rest)
  await trigger.click()
  const dialog = page.getByRole('dialog')
  await expect.element(dialog.getByRole('heading', { name: '未完成需求' })).toBeVisible()
  const rows = dialog.getByRole('button', { name: /RM-/ })
  expect(rows.elements()).toHaveLength(5)
  await expect.element(dialog.getByText(/已完成样例|已取消样例/)).not.toBeInTheDocument()
  await dialog.getByRole('button', { name: /跨渠道对账/ }).click()
  await dialog.getByRole('button', { name: '返回清单' }).click()
  expect(rows.elements()).toHaveLength(5)
  await userEvent.keyboard('{Escape}')
  await expect.element(trigger).toHaveFocus()
  await expect.element(progress.getByRole('button', { name: /收起 支付与退款/ })).toBeVisible()
  await progress.getByRole('button', { name: /查看全部 6 项需求/ }).click()
  await expect.element(dialog.getByRole('heading', { name: '全部需求' })).toBeVisible()
  expect(rows.elements()).toHaveLength(6)
  await expect.element(dialog.getByText('已完成样例')).toBeVisible()
  await expect.element(dialog.getByText('已取消样例')).toBeVisible()
})

it('aligns the wide dashboard with its shell and reflows risk cards without losing actions', async () => {
  const risks = await setup()
  const board = page.getByRole('region', { name: '版本工作台' })
  const progress = page.getByRole('region', { name: '版本进度', exact: true })
  const settled = () => Promise.allSettled(board.element().getAnimations({ subtree: true })
    .filter(a => a.timeline === document.timeline && a.playState === 'running' &&
      a.effect?.getTiming().iterations !== Infinity).map(a => a.finished))
  await settled()
  const top = () => progress.element().getBoundingClientRect().top
  const start = top()
  const bounds = board.element().getBoundingClientRect()
  expect(bounds.width).toBeGreaterThan(1824)
  expect(Math.abs(bounds.left - document.querySelector('header [aria-current=page]')!.getBoundingClientRect().left)).toBeLessThan(4)
  const meter = progress.element().querySelector('[data-progress]')!
  const issue = document.getElementById('dashboard-list-1')!
  const x = (el: Element) => el.getBoundingClientRect().left
  expect(Math.abs(x(meter) - x(issue.children[3]))).toBeLessThan(1)
  expect(Math.abs(x(meter.nextElementSibling!) - x(issue.children[4]))).toBeLessThan(1)
  const next = risks.getByRole('button', { name: '下一组风险' })
  await next.click()
  expect(top()).toBe(start)
  const link = risks.getByRole('button', { name: /查看全部 5 项未完成需求/ })
  const title = risks.getByRole('heading', { name: '会员增长' })
  expect(link.element().getBoundingClientRect().left).toBeGreaterThan(title.element().getBoundingClientRect().right)
  await next.click()
  expect(top()).toBe(start)
  await risks.getByRole('button', { name: '上一组风险' }).click()
  for (const width of [3440, 1440, 390, 320]) {
    await page.viewport(width, 1024)
    await settled()
    await expect.element(link).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    for (const el of [risks.element(), link.element(), progress.element()]) {
      expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth + 1)
    }
    if (width === 1440) expect(link.element().getBoundingClientRect().top).toBeGreaterThan(title.element().getBoundingClientRect().bottom)
    await page.screenshot({ path: `../../.vitest/review/issue-actions-${width}.png` })
  }
})
