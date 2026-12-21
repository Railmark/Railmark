import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Button } from '@/components/ui/button'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'

function expectCurrentBreadcrumbFits() {
  const link = document.querySelector<HTMLElement>('[data-slot=breadcrumbs-item]:last-child [data-slot=link]')!
  const label = link.querySelector('span') ?? link
  const header = link.closest('header')!
  const text = document.createRange()
  text.selectNodeContents(label)
  const bounds = label.getBoundingClientRect()
  expect(bounds.width).toBeGreaterThan(0)
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1)
  for (const rect of text.getClientRects()) {
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 1)
    expect(rect.right).toBeLessThanOrEqual(bounds.right + 1)
    expect(rect.top).toBeGreaterThanOrEqual(bounds.top)
    expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom)
  }
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth)
}

test('keeps the current breadcrumb readable when the title bar and toolbar actions take up space', async () => {
  await page.viewport(320, 640)
  const onHome = vi.fn()
  const toolbar = (area: string, context: string, details = false) => (
    <SidebarProvider className="w-full">
      <main className="w-full [--mygo-titlebar-inset-right:70px]">
        <WorkspaceToolbar area={area} context={context} details={details} onHome={onHome} onContext={vi.fn()}
          loaded onSearch={vi.fn()} onSettings={vi.fn()} settingsOpen={false}
          messages={<Button type="button" variant="ghost" size="icon-xs" aria-label="Inbox">•</Button>} />
      </main>
    </SidebarProvider>
  )
  const app = await render(toolbar('Team & bots', 'Teams and people'))
  await expect.element(page.getByText('Teams and people', { exact: true })).toBeVisible()
  expectCurrentBreadcrumbFits()
  await page.getByRole('link', { name: 'Team & bots', exact: true }).click()
  expect(onHome).toHaveBeenCalledOnce()

  await app.rerender(toolbar('组织与 Bot', '需求立项与版本交付验收团队'))
  expectCurrentBreadcrumbFits()

  await app.rerender(toolbar('版本工作台', 'AnUnbrokenReleaseNameThatExceedsTheToolbarWidth'.repeat(2), true))
  expectCurrentBreadcrumbFits()
})
