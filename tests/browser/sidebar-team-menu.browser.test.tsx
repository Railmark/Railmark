import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Sidebar as UISidebar } from '@/components/ui/sidebar'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { SidebarTeamMenu } from '@/components/workspace/sidebar/sidebar-team-menu'
import { WorkspaceApp } from '@/components/workspace/shell/workspace-app'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useWorkspace } from '@/lib/workspace-store'

describe('SidebarTeamMenu (browser)', () => {
  beforeEach(async () => {
    useTeamStore.setState({ initialized: false })
    await useTeamStore.getState().bootstrap()
  })

  it('expands/collapses submenu with inert protection and dispatches section changes', async () => {
    const onSelect = vi.fn()
    await render(
      <SidebarProvider>
        <nav aria-label="sidebar">
          <ul className="w-60 p-2">
            <SidebarTeamMenu view="dashboard" onSelect={onSelect} />
          </ul>
        </nav>
      </SidebarProvider>,
    )

    const parentBtn = page.getByRole('button', { name: '团队与 AI' })
    await expect.element(parentBtn).toHaveAttribute('aria-expanded', 'false')

    const submenu = document.getElementById('sidebar-team-submenu')
    expect(submenu?.getAttribute('data-open')).toBe('false')
    expect(submenu?.hasAttribute('inert')).toBe(true)

    await parentBtn.click()
    await expect.element(parentBtn).toHaveAttribute('aria-expanded', 'true')
    expect(submenu?.getAttribute('data-open')).toBe('true')
    expect(submenu?.hasAttribute('inert')).toBe(false)

    await page.getByRole('button', { name: '成员', exact: true }).click()
    expect(onSelect).toHaveBeenCalledWith('team-squads')

    await expect.element(page.getByRole('button', { name: '团队与成员', exact: true })).not.toBeInTheDocument()

    await page.getByRole('button', { name: /AI 助手/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-bots')

    await page.getByRole('button', { name: /自动化流程/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-workflow')
  })

  it('opens dropdown menu when sidebar is collapsed into icon mode', async () => {
    const onSelect = vi.fn()
    await page.viewport(1280, 800)
    await render(
      <SidebarProvider defaultOpen={false}>
        <nav aria-label="collapsed sidebar">
          <ul className="w-12 p-1">
            <SidebarTeamMenu view="team-members" onSelect={onSelect} />
          </ul>
        </nav>
      </SidebarProvider>,
    )

    await page.getByRole('button', { name: '团队与 AI' }).click()
    await expect.element(page.getByRole('menuitemradio', { name: '成员' })).toHaveAttribute('aria-checked', 'true')
    const item = page.getByRole('menuitemradio', { name: /自动化流程/ })
    await expect.element(item).toBeVisible()
    await item.click()
    expect(onSelect).toHaveBeenCalledWith('team-workflow')
  })

  it('resizes the desktop workspace once per toggle and transfers keyboard focus', async () => {
    await page.viewport(1440, 900)
    useWorkspace.setState(useWorkspace.getInitialState())
    await render(<div className="h-dvh"><WorkspaceApp /></div>)
    const collapse = page.getByRole('button', { name: '收起侧栏' })
    const expand = page.getByRole('button', { name: '展开侧栏' })
    await expect.element(collapse).toBeVisible()
    const inset = document.querySelector<HTMLElement>('[data-slot=sidebar-inset]')!
    const gap = document.querySelector<HTMLElement>('[data-slot=sidebar-gap]')!
    const sidebar = document.querySelector<HTMLElement>('[data-slot=sidebar-container]')!
    const header = inset.querySelector('header')!
    const transitions: string[] = []
    for (const el of [inset, gap, sidebar, header]) {
      el.addEventListener('transitionrun', event => {
        if (event.target === el) transitions.push(event.propertyName)
      })
    }
    const full = gap.offsetWidth
    expect(full).toBeGreaterThan(0)
    const original = [inset.clientWidth, header.getBoundingClientRect().left]
    collapse.element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(expand).toHaveFocus()
    expect(gap.offsetWidth).toBe(0)
    expect(inset.clientWidth).toBe(original[0] + full)
    expect(sidebar.inert).toBe(true)
    await userEvent.keyboard('{Enter}')
    await expect.element(collapse).toHaveFocus()
    await Promise.allSettled(sidebar.getAnimations().map(animation => animation.finished))
    const collab = page.getByRole('button', { name: '协作空间' })
    await expect.element(collab).toBeVisible()
    await expect.element(collab).toBeEnabled()
    expect([inset.clientWidth, header.getBoundingClientRect().left]).toEqual(original)
    expect(sidebar.inert).toBe(false)
    expect(transitions.filter(property => /width|padding|margin/.test(property))).toEqual([])
  })

  it('keeps expanded button layout and marks container inert when collapsed in offcanvas mode', async () => {
    await page.viewport(1280, 800)
    await render(
      <SidebarProvider defaultOpen={false}>
        <UISidebar variant="inset" collapsible="offcanvas" aria-label="工作区导航">
          <nav aria-label="offcanvas sidebar">
            <ul className="w-60 p-2">
              <SidebarTeamMenu view="team-squads" onSelect={vi.fn()} />
            </ul>
          </nav>
        </UISidebar>
      </SidebarProvider>,
    )

    const container = document.querySelector('[data-slot="sidebar-container"]')
    expect(container?.hasAttribute('inert')).toBe(true)
    expect(container?.getAttribute('aria-hidden')).toBe('true')
    const parentBtn = container?.querySelector('button[aria-controls="sidebar-team-submenu"]')
    expect(parentBtn?.getAttribute('aria-expanded')).toBe('true')
  })
})
