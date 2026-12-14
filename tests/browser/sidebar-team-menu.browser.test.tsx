import { beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Sidebar as UISidebar } from '../../components/ui/sidebar'
import { SidebarProvider } from '../../components/ui/sidebar-provider'
import { SidebarTeamMenu } from '../../components/workspace/sidebar/sidebar-team-menu'
import { useTeamStore } from '../../lib/cloud/team-store'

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

    const parentBtn = page.getByRole('button', { name: '组织与 Bot' })
    await expect.element(parentBtn).toHaveAttribute('aria-expanded', 'false')

    const submenu = document.getElementById('sidebar-team-submenu')
    expect(submenu?.getAttribute('data-open')).toBe('false')
    expect(submenu?.hasAttribute('inert')).toBe(true)

    await parentBtn.click()
    await expect.element(parentBtn).toHaveAttribute('aria-expanded', 'true')
    expect(submenu?.getAttribute('data-open')).toBe('true')
    expect(submenu?.hasAttribute('inert')).toBe(false)

    await page.getByRole('button', { name: /小团队/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-squads')

    await page.getByRole('button', { name: /成员/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-members')

    await page.getByRole('button', { name: /Bot 机器/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-bots')

    await page.getByRole('button', { name: /编排流/ }).click()
    expect(onSelect).toHaveBeenCalledWith('team-workflow')
  })

  it('opens dropdown menu when sidebar is collapsed into icon mode', async () => {
    const onSelect = vi.fn()
    await page.viewport(1280, 800)
    await render(
      <SidebarProvider defaultOpen={false}>
        <nav aria-label="collapsed sidebar">
          <ul className="w-12 p-1">
            <SidebarTeamMenu view="team-squads" onSelect={onSelect} />
          </ul>
        </nav>
      </SidebarProvider>,
    )

    await page.getByRole('button', { name: '组织与 Bot' }).click()
    const item = page.getByRole('menuitemradio', { name: /编排流/ })
    await expect.element(item).toBeVisible()
    await item.click()
    expect(onSelect).toHaveBeenCalledWith('team-workflow')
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
