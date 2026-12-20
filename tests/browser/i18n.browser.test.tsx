import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'

test('English workspace navigation and settings follow the browser at startup', async () => {
  await page.viewport(1280, 820)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR', 'en-GB'])
  const { DesktopProfiles } = await import('../../components/workspace/shell/desktop-profiles')
  const { ThemeSync } = await import('../../components/ui/theme-sync')
  const { WorkspaceApp } = await import('../../components/workspace/shell/workspace-app')
  const original = document.documentElement.lang
  const screen = await render(<DesktopProfiles><ThemeSync><WorkspaceApp /></ThemeSync></DesktopProfiles>)
  try {
    await expect.element(page.getByRole('tab', { name: 'Schedule' })).toBeVisible()
    expect(document.documentElement.lang).toBe('en-US')
    await page.getByRole('button', { name: 'Backlog', exact: true }).click()
    await expect.element(page.getByRole('tab', { name: 'Review queue' })).toBeVisible()
    await page.getByRole('button', { name: 'Local projects', exact: true }).click()
    await expect.element(page.getByRole('tab', { name: 'Version matrix' })).toBeVisible()
    await page.getByRole('link', { name: /Workspace settings/ }).click()
    await expect.element(page.getByRole('radio', { name: 'Paper Light' })).toBeVisible()
  } finally {
    await screen.unmount()
    document.documentElement.lang = original
  }
})
