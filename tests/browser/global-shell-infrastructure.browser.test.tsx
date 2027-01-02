import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Dashboard } from '@/components/workspace/dashboard/dashboard'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { DISMISS_TIPS_EVENT } from '@/components/ui/tip'
import { WorkspaceHeaderProvider } from '@/components/workspace/shell/workspace-header-layout'
import { WorkspacePanels } from '@/components/workspace/shell/workspace-panels'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'
import { useTeamStore } from '@/lib/cloud/team-store'
import { setAppLocale } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { makeProject, makeReq, makeVersion } from './dashboard-fixture'

vi.mock('@/components/workspace/git/git-panel-content', () => ({
  GitPanelContent: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="mock-git-panel">
      <button type="button" onClick={onClose}>close-git</button>
    </div>
  ),
}))

const populated: Workspace = {
  versions: [
    makeVersion({ id: 201, name: 'v2.3 · 稳定版', state: 'open', releaseDate: '2026-12-18' }),
    makeVersion({ id: 202, name: 'v2.4 · 工作台', state: 'open', health: 'at_risk', releaseDate: '2026-12-24' }),
  ],
  requirements: [
    makeReq({ id: 1, versionId: 202, title: '重构时间线', direction: '核心交易', state: 'in_progress' }),
    makeReq({ id: 2, versionId: 201, title: '优化脚本', direction: '平台工程', state: 'todo' }),
    makeReq({ id: 3, versionId: 201, title: '补全指标', direction: '设计系统', state: 'todo' }),
  ],
  projects: [makeProject(1, 'Railmark')],
  lastVersionId: 202, projectGrouping: false, versionSortMode: 'custom',
}

const sampleGit: GitRequest = {
  projectId: 1,
  name: 'Railmark',
  directoryId: 10,
  path: '/tmp/railmark-demo',
}

function ShellFixture({
  width,
  area = '版本工作台',
  context,
  details = false,
  children,
}: {
  width: number
  area?: string
  context?: string
  details?: boolean
  children?: React.ReactNode
}) {
  return (
    <SidebarProvider>
      <WorkspaceHeaderProvider>
        <div style={{ width }} className="flex h-[560px] flex-col overflow-hidden">
          <WorkspaceToolbar
            area={area}
            context={context}
            details={details}
            loaded
            settingsOpen={false}
            onHome={vi.fn()}
            onContext={vi.fn()}
            onSearch={vi.fn()}
            onSettings={vi.fn()}
          />
          <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
        </div>
      </WorkspaceHeaderProvider>
    </SidebarProvider>
  )
}

describe('Global Shell A1–A5 infrastructure', () => {
  beforeEach(async () => {
    setAppLocale('zh-CN')
    document.documentElement.lang = 'zh-CN'
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('A1: adapts header across 3 container widths with 2x2 business-line grid', async () => {
    await page.viewport(1280, 760)
    const wide = await render(
      <ShellFixture width={1120}>
        <Dashboard data={populated} onCreate={vi.fn()} onCreateDirection={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </ShellFixture>,
    )
    await vi.waitFor(() => {
      expect(document.querySelector('[data-filter-trigger="compact"]')).toBeNull()
    })
    const wideSearch = page.getByRole('button', { name: /搜索或命令/ }).element()
    expect(wideSearch.getBoundingClientRect().width).toBeGreaterThan(80)
    await wide.unmount()

    const tier2 = await render(
      <ShellFixture width={980}>
        <Dashboard data={populated} onCreate={vi.fn()} onCreateDirection={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </ShellFixture>,
    )
    await vi.waitFor(() => {
      expect(document.querySelector('[data-filter-trigger="compact"]')).not.toBeNull()
    })
    const compactBtn = document.querySelector('[data-filter-trigger="compact"]')!
    const r0 = compactBtn.getBoundingClientRect()
    await userEvent.click(compactBtn)
    const bizGroup = page.getByRole('group', { name: '按业务线筛选' }).element()
    const gridCols = getComputedStyle(bizGroup.querySelector('div')!).gridTemplateColumns
    expect(gridCols.trim().split(/\s+/).length).toBe(2)
    await page.getByRole('button', { name: '核心交易' }).click()
    await page.getByRole('button', { name: /需关注/ }).click()
    expect(compactBtn.getBoundingClientRect().width).toBe(r0.width)
    expect(compactBtn.getBoundingClientRect().height).toBe(r0.height)
    await tier2.unmount()

    const tier3 = await render(
      <ShellFixture width={820}>
        <Dashboard data={populated} onCreate={vi.fn()} onCreateDirection={vi.fn()} onVersion={vi.fn()} onProjects={vi.fn()} onProject={vi.fn()} />
      </ShellFixture>,
    )
    await vi.waitFor(() => {
      const searchBtn = page.getByRole('button', { name: /搜索或命令/ }).element()
      expect(Math.round(searchBtn.getBoundingClientRect().width)).toBe(28)
      expect(Math.round(searchBtn.getBoundingClientRect().height)).toBe(28)
    })
    const header = document.querySelector('header')!
    expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(48)
    const tablist = document.querySelector('[role="tablist"]')!
    expect(tablist.scrollWidth).toBeLessThanOrEqual(tablist.clientWidth + 1)
    await tier3.unmount()
  })

  it('A2: unmounts Git panel synchronously on route change and cleanly on manual close', async () => {
    await page.viewport(1280, 760)
    function Harness() {
      const [route, setRoute] = useState<'requirement' | 'collab'>('requirement')
      const [req, setReq] = useState<GitRequest | undefined>(sampleGit)
      return (
        <div className="flex h-[560px] flex-col">
          <div>
            <button type="button" onClick={() => { setRoute('collab'); setReq(undefined) }}>go-collab</button>
            <button type="button" onClick={() => setReq(undefined)}>close-same-route</button>
          </div>
          <WorkspacePanels routeKey={route} request={req} onClose={() => setReq(undefined)} onProject={vi.fn()} onConflict={vi.fn()}>
            <div data-testid="route-body">{route}</div>
          </WorkspacePanels>
        </div>
      )
    }

    const view = await render(<Harness />)
    expect(document.getElementById('git-panel')).not.toBeNull()
    await page.getByRole('button', { name: 'go-collab' }).click()
    // Synchronous unmount on cross-route navigation: 0ms, no zombie inert dock.
    expect(document.getElementById('git-panel')).toBeNull()
    expect(document.querySelector('[data-testid="route-body"]')?.textContent).toBe('collab')
    await view.unmount()

    const view2 = await render(<Harness />)
    expect(document.getElementById('git-panel')).not.toBeNull()
    await page.getByRole('button', { name: 'close-same-route' }).click()
    await vi.waitFor(() => {
      expect(document.getElementById('git-panel')).toBeNull()
    }, { timeout: 500 })
    await view2.unmount()
  })

  it('A3: blurs focused descendant on hidden and broadcasts dismiss-tips on hide and route change', async () => {
    await page.viewport(1280, 760)
    const dismissed = vi.fn()
    window.addEventListener(DISMISS_TIPS_EVENT, dismissed)

    function Harness() {
      const [hidden, setHidden] = useState(false)
      const [route, setRoute] = useState('collab')
      return (
        <>
          <button type="button" onClick={() => setHidden(true)}>open-settings</button>
          <button type="button" onClick={() => setRoute('team-workflow')}>switch-route</button>
          <WorkspacePanels hidden={hidden} routeKey={route} onClose={vi.fn()} onProject={vi.fn()} onConflict={vi.fn()}>
            <button type="button" id="inside-focus-btn">inside</button>
          </WorkspacePanels>
        </>
      )
    }

    const view = await render(<Harness />)
    const inside = document.getElementById('inside-focus-btn')!
    inside.focus()
    expect(document.activeElement).toBe(inside)
    dismissed.mockClear()

    await page.getByRole('button', { name: 'open-settings' }).click()
    expect(document.activeElement).not.toBe(inside)
    expect(dismissed).toHaveBeenCalledTimes(1)

    await page.getByRole('button', { name: 'switch-route' }).click()
    expect(dismissed).toHaveBeenCalledTimes(2)
    window.removeEventListener(DISMISS_TIPS_EVENT, dismissed)
    await view.unmount()
  })

  it('A5: keeps long 3-level breadcrumbs single-line at <= 48px with zero native title attrs', async () => {
    await page.viewport(1040, 680)
    await render(
      <ShellFixture
        width={780}
        area="版本工作台"
        context="v2.14.0-rc.3 · 跨平台工作台稳定性与全局壳层重构里程碑非常非常长的名称"
        details
      />,
    )
    const header = document.querySelector('header')!
    expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(48)
    const nav = header.querySelector('[aria-label="当前位置"]')!
    expect(getComputedStyle(nav).flexWrap).toBe('nowrap')
    expect(header.querySelectorAll('[title]').length).toBe(0)
    for (const el of nav.querySelectorAll('[class*="breadcrumbLabel"]')) {
      expect(getComputedStyle(el).whiteSpace).toBe('nowrap')
      expect(getComputedStyle(el).textOverflow).toBe('ellipsis')
    }
    expect(nav.querySelectorAll('[class*="breadcrumbLabel"]').length).toBe(3)
  })
})
