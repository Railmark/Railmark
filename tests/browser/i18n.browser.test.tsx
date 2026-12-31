import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { makeVersion } from './dashboard-fixture'

test('the workspace follows the primary language and switches in settings without reloading', async () => {
  await page.viewport(1280, 820)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['fr-FR', 'zh-CN'])
  const { LANGUAGE_STORAGE_KEY } = await import('@/lib/i18n')
  const { DesktopProfiles } = await import('@/components/workspace/shell/desktop-profiles')
  const { ThemeSync } = await import('@/components/ui/theme-sync')
  const { WorkspaceApp } = await import('@/components/workspace/shell/workspace-app')
  const { useWorkspace } = await import('@/lib/workspace-store')
  const original = document.documentElement.lang
  const screen = await render(<DesktopProfiles><ThemeSync><WorkspaceApp /></ThemeSync></DesktopProfiles>)
  try {
    await expect.element(page.getByRole('tab', { name: 'Schedule' })).toBeVisible()
    expect(document.documentElement.lang).toBe('en-US')
    await page.getByRole('button', { name: 'Backlog', exact: true }).click()
    await expect.element(page.getByRole('tab', { name: 'Review queue' })).toBeVisible()
    await page.getByRole('button', { name: 'Local projects', exact: true }).click()
    await expect.element(page.getByRole('tab', { name: 'Directory' })).toHaveAttribute('aria-selected', 'true')
    await expect.element(page.getByRole('tab', { name: 'Git workspace' })).toBeVisible()
    await expect.element(page.getByRole('tab', { name: 'Version matrix' })).not.toBeInTheDocument()
    await page.getByRole('link', { name: /Workspace settings/ }).click()
    await expect.element(page.getByRole('radio', { name: 'Paper Light' })).toBeVisible()
    const version = makeVersion({ id: 1, name: 'v1.0', health: 'off_track' })
    useWorkspace.setState(({ data }) => ({ data: { ...data!, versions: [version] } }))
    const row = page.getByRole('option', { name: /v1\.0/ })
    await expect.element(row).toHaveAccessibleName(/Delayed · Originally scheduled for 2026-12-20/)
    await page.getByRole('button', { name: /Interface language/ }).click()
    await page.getByRole('option', { name: '简体中文' }).click()
    await expect.element(page.getByRole('radio', { name: '纸白亮色' })).toBeVisible()
    await expect.element(row).toHaveAccessibleName(/延期 · 原定 2026-12-20/)
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('zh-CN')
    await page.getByRole('button', { name: /界面语言/ }).click()
    await page.getByRole('option', { name: '跟随系统语言' }).click()
    await expect.element(page.getByRole('radio', { name: 'Paper Light' })).toBeVisible()
    await expect.element(row).toHaveAccessibleName(/Delayed · Originally scheduled for 2026-12-20/)
    expect(document.documentElement.lang).toBe('en-US')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull()
  } finally {
    await screen.unmount()
    localStorage.removeItem(LANGUAGE_STORAGE_KEY)
    document.documentElement.lang = original
  }
})
