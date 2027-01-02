import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dashboard } from '@/components/workspace/dashboard/dashboard'
import { LoadingSwap } from '@/components/workspace/shared/loading-swap'
import { ViewTransition } from '@/components/ui/view-transition'
import {
  WorkspaceHeaderActionsTarget,
  WorkspaceHeaderProvider,
  WorkspaceHeaderTabsTarget,
} from '@/components/workspace/shell/workspace-header-layout'
import shellStyles from '@/components/workspace/shell/shell.module.scss'
import { useTeamStore } from '@/lib/cloud/team-store'
import { appLocale, setAppLocale } from '@/lib/i18n'
import { useColdStartStore } from '@/lib/onboarding/cold-start-store'
import type { Workspace } from '@/lib/mygo'
import { makeProject, makeReq, makeVersion } from './dashboard-fixture'

const SHOTS = '../../.vitest/review'
const populated: Workspace = {
  versions: [
    makeVersion({ id: 201, name: 'v2.3 · 稳定版', state: 'open', releaseDate: '2026-12-18' }),
    makeVersion({ id: 202, name: 'v2.4 · 工作台', state: 'open', health: 'at_risk', releaseDate: '2026-12-24' }),
    makeVersion({ id: 203, name: 'v2.2 · 已归档', state: 'released', releaseDate: '2026-12-10' }),
  ],
  requirements: [
    makeReq({ id: 1, versionId: 202, title: '重构时间线', direction: '核心交易', state: 'in_progress' }),
    makeReq({ id: 2, versionId: 201, title: '优化构建脚本', direction: '平台工程', state: 'todo' }),
  ],
  projects: [makeProject(1, 'Railmark')],
  lastVersionId: 202, projectGrouping: false, versionSortMode: 'custom',
}
const empty: Workspace = {
  versions: [], requirements: [], projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'custom',
}

function HeaderShell({ children, realChain = false }: { children: React.ReactNode, realChain?: boolean }) {
  return (
    <WorkspaceHeaderProvider>
      <div className="flex h-screen min-w-0 flex-col">
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-separator px-4">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 whitespace-nowrap text-sm font-semibold">
              {appLocale === 'en-US' ? 'Versions' : '版本工作台'}
            </span>
            <WorkspaceHeaderTabsTarget />
          </div>
          <div className="flex shrink-0 items-center gap-2"><WorkspaceHeaderActionsTarget /></div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto">
          {realChain ? (
            <div className={`${shellStyles.content} ${shellStyles.dashboardContent}`}>
              <LoadingSwap loading={false} page="dashboard" fallback={null}>
                <ViewTransition transitionKey="route:dashboard" className="flex min-h-0 flex-1 flex-col">
                  {children}
                </ViewTransition>
              </LoadingSwap>
            </div>
          ) : (
            <div className="flex min-h-full flex-col px-4">{children}</div>
          )}
        </main>
      </div>
    </WorkspaceHeaderProvider>
  )
}

function measureRect(el: Element) {
  const { width, height } = el.getBoundingClientRect()
  return { width: Math.round(width * 10) / 10, height: Math.round(height * 10) / 10 }
}

const waitFinite = () => Promise.allSettled(
  document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished),
)

describe('Dashboard responsive header & Empty State A', () => {
  const initialLocale = appLocale

  beforeEach(async () => {
    setAppLocale('zh-CN')
    document.documentElement.lang = 'zh-CN'
    delete document.documentElement.dataset.launcherCover
    useColdStartStore.getState().dismiss()
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  afterEach(() => {
    delete document.documentElement.dataset.launcherCover
    useColdStartStore.getState().restore()
    document.documentElement.classList.remove('dark')
    document.documentElement.removeAttribute('data-palette')
    setAppLocale(initialLocale)
    document.documentElement.lang = initialLocale
  })

  it('collapses filters into a fixed-width popover with zero tab scrollbars at 1040x680', async () => {
    await page.viewport(1040, 680)
    await render(
      <HeaderShell>
        <Dashboard data={populated} onCreate={vi.fn()} onCreateDirection={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </HeaderShell>,
    )
    const tablist = document.querySelector('[role="tablist"]')!
    expect(tablist.scrollWidth).toBeLessThanOrEqual(tablist.clientWidth + 1)
    expect(tablist.scrollHeight).toBeLessThanOrEqual(tablist.clientHeight + 1)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1040)

    const trigger = page.getByRole('button', { name: '筛选' })
    const r0 = measureRect(trigger.element())
    await trigger.click()
    await expect.element(page.getByRole('heading', { name: '筛选条件' })).toBeVisible()
    await page.getByRole('button', { name: '核心交易' }).click()
    const trigger1 = document.querySelector('[data-filter-trigger="compact"]')!
    expect(measureRect(trigger1)).toEqual(r0)
    await page.getByRole('button', { name: /需关注/ }).click()
    expect(measureRect(trigger1)).toEqual(r0)
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('heading', { name: '筛选条件' })).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger1)
    await page.getByRole('button', { name: /筛选（已启用 2 项）/ }).click()
    await page.getByRole('button', { name: '重置筛选' }).click()
    expect(measureRect(trigger1)).toEqual(r0)
    expect(r0).toEqual({ width: 96, height: 28 })
  })

  it('orders heading -> copy -> blueprint -> actions, centers optically, and settles once', async () => {
    for (const [w, h] of [[1280, 960], [1040, 680]] as const) {
      await page.viewport(w, h)
      const view = await render(
        <HeaderShell realChain>
          <Dashboard data={empty} onCreate={vi.fn()} onCreateDirection={vi.fn()} onCreateRequirement={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
        </HeaderShell>,
      )
      const h2El = page.getByRole('heading', { name: '还没有迭代版本' }).element()
      const pEl = document.querySelector('[data-dashboard-empty="true"] p')!
      const blueprint = document.querySelector('[data-empty-blueprint="true"]')!
      const actionsEl = page.getByRole('button', { name: '新建首个版本' }).element().parentElement!

      expect(document.querySelector('[data-filter-trigger="compact"]')).toBeNull()
      await expect.element(page.getByRole('button', { name: '新建版本', exact: true })).not.toBeInTheDocument()

      const stageAnims = document.getAnimations().filter(a => a.effect instanceof KeyframeEffect && blueprint.contains((a.effect as KeyframeEffect).target))
      expect(stageAnims.length).toBeGreaterThan(0)
      for (const anim of stageAnims) expect(anim.effect!.getComputedTiming().iterations).toBe(1)

      if (w === 1280) {
        document.documentElement.dataset.launcherCover = 'true'
        await vi.waitFor(() => expect(getComputedStyle(document.querySelector('[data-stage="1"] span')!).animationPlayState).toBe('paused'))
        delete document.documentElement.dataset.launcherCover
      }

      await waitFinite()

      // Reading order: heading -> paragraph -> blueprint -> actions
      const h2Rect = h2El.getBoundingClientRect()
      const pRect = pEl.getBoundingClientRect()
      const bpRect = blueprint.getBoundingClientRect()
      const actionsRect = actionsEl.getBoundingClientRect()
      expect(h2Rect.bottom).toBeLessThanOrEqual(pRect.top + 2)
      expect(pRect.bottom).toBeLessThanOrEqual(bpRect.top)
      expect(bpRect.bottom).toBeLessThanOrEqual(actionsRect.top)

      // Settled end state: readyBadge stays permanently visible at opacity 1
      expect(getComputedStyle(document.querySelector('[data-stage="3"] [class*="readyBadge"]')!).opacity).toBe('1')

      // Vertical & horizontal optical centering + equal card width
      const mainRect = document.querySelector('main')!.getBoundingClientRect()
      const emptyStateRect = document.querySelector('[data-dashboard-empty="true"] > div')!.getBoundingClientRect()
      expect(Math.abs((emptyStateRect.top + emptyStateRect.bottom) / 2 - (mainRect.top + mainRect.bottom) / 2)).toBeLessThanOrEqual(24)
      const row = document.querySelector('[data-stage="1"]')!
      const nodeRect = row.children[1].getBoundingClientRect()
      const cardRect = row.children[2].getBoundingClientRect()
      expect(Math.abs((nodeRect.left + cardRect.right) / 2 - (h2Rect.left + h2Rect.right) / 2)).toBeLessThanOrEqual(16)
      expect(new Set([...document.querySelectorAll('[data-stage]')].map(r => Math.round(r.children[2].getBoundingClientRect().right))).size).toBe(1)

      await page.screenshot({ path: `${SHOTS}/empty-v2-zh-light-${w}x${h}.png` })
      await view.unmount()
    }
  })

  it('keeps the 3 blueprint rows purely decorative and immune to hover, click, and focus', async () => {
    await page.viewport(1040, 680)
    await render(
      <HeaderShell realChain>
        <Dashboard data={empty} onCreate={vi.fn()} onCreateRequirement={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </HeaderShell>,
    )
    const blueprint = document.querySelector('[data-empty-blueprint="true"]')!
    expect(getComputedStyle(blueprint).pointerEvents).toBe('none')
    expect(blueprint.getAttribute('aria-hidden')).toBe('true')
    expect(blueprint.querySelectorAll('[tabindex]').length).toBe(0)
    await waitFinite()

    const baseline = blueprint.getBoundingClientRect()
    const beforeFocus = document.activeElement
    for (const row of document.querySelectorAll('[data-stage]')) {
      const r = row.getBoundingClientRect()
      await userEvent.click(document.body, { position: { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
      expect(blueprint.hasAttribute('data-focus')).toBe(false)
      expect(document.activeElement).toBe(beforeFocus)
      const after = blueprint.getBoundingClientRect()
      expect({ w: after.width, h: after.height, x: after.x, y: after.y }).toEqual({
        w: baseline.width, h: baseline.height, x: baseline.x, y: baseline.y,
      })
    }

    document.documentElement.setAttribute('data-palette', 'linear-dark')
    document.documentElement.classList.add('dark')
    await waitFinite()
    await page.screenshot({ path: `${SHOTS}/empty-v2-zh-dark-1040x680.png` })
  })

  it('translates Empty State A and compact Filters popover in en-US with fixed trigger size', async () => {
    setAppLocale('en-US')
    document.documentElement.lang = 'en-US'
    await page.viewport(1040, 680)
    const view = await render(
      <HeaderShell realChain>
        <Dashboard data={{ ...empty, projects: [makeProject(1, 'Railmark')] }} onCreate={vi.fn()} onCreateRequirement={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </HeaderShell>,
    )
    await expect.element(page.getByRole('heading', { name: 'No versions yet' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Create first version' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'View local projects (1)' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Draft with AI' })).toBeVisible()
    expect(document.body.textContent).not.toMatch(/[\u4e00-\u9fa5]/)
    await waitFinite()
    await page.screenshot({ path: `${SHOTS}/empty-v2-en-light-1040x680.png` })
    await view.unmount()

    await render(
      <HeaderShell>
        <Dashboard data={populated} onCreate={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </HeaderShell>,
    )
    const trigger = document.querySelector('[data-filter-trigger="compact"]')!
    const r0 = measureRect(trigger)
    expect(r0).toEqual({ width: 108, height: 28 })
    await page.getByRole('button', { name: 'Filters' }).click()
    const dialog = page.getByRole('dialog')
    await expect.element(dialog.getByRole('heading', { name: 'Filters' })).toBeVisible()
    await dialog.getByRole('button', { name: /Needs attention|Attention|In progress|Active/ }).first().click()
    expect(measureRect(trigger)).toEqual(r0)
    await dialog.getByRole('button', { name: '核心交易' }).click()
    expect(measureRect(trigger)).toEqual(r0)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1040)
  })

  it('keeps Empty State A overflow-free on 390x844 mobile viewport', async () => {
    await page.viewport(390, 844)
    await render(
      <Dashboard data={empty} onCreate={vi.fn()} onCreateRequirement={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />,
    )
    await expect.element(page.getByRole('heading', { name: '还没有迭代版本' })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await waitFinite()
    await page.screenshot({ path: `${SHOTS}/empty-v2-zh-light-390x844.png` })
  })

  it('walks through cold-start onboarding, demo-notes-app relay, clearDemo, and dismiss/restore', async () => {
    useColdStartStore.getState().restore()
    await page.viewport(1280, 900)
    await render(
      <HeaderShell realChain>
        <Dashboard data={empty} onCreate={vi.fn()} onCreateRequirement={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} onTeamSection={vi.fn()} />
      </HeaderShell>,
    )
    await expect.element(page.getByRole('heading', { name: '90 秒跑通首单' })).toBeVisible()
    await page.getByRole('button', { name: '载入示例项目体验' }).click()
    await expect.element(page.getByText('demo-notes-app')).toBeVisible()
    await expect.element(page.getByText('0 / 2')).toBeVisible()
    await expect.element(page.getByText('2 / 3')).toBeVisible()
    await page.getByRole('button', { name: '推进至下一阶段' }).click()
    await expect.element(page.getByText('1 / 2')).toBeVisible()
    await expect.element(page.getByText('3 / 3')).toBeVisible()
    await page.getByRole('button', { name: '清空示例' }).click()
    await expect.element(page.getByRole('heading', { name: '90 秒跑通首单' })).toBeVisible()
    await page.getByRole('button', { name: '暂不引导' }).click()
    await expect.element(page.getByRole('heading', { name: '还没有迭代版本' })).toBeVisible()
    await page.getByRole('button', { name: '重新显示新手引导' }).click()
    await expect.element(page.getByRole('heading', { name: '90 秒跑通首单' })).toBeVisible()
  })
})
