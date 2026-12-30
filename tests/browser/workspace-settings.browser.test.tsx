import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { setAppLocale } from '@/lib/i18n'
import { useWorkspaceSettingsRoute } from '@/components/workspace/shell/use-ai-settings-route'
import { WorkspaceHeaderProvider, WorkspaceHeaderSlot } from '@/components/workspace/shell/workspace-header-layout'
import { WorkspaceSettingsPage } from '@/components/workspace/shell/workspace-settings-page'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'

function UnifiedSettingsHarness() {
  const route = useWorkspaceSettingsRoute()
  return (
    <SidebarProvider>
      <div className="w-full min-w-0 p-4">
        <WorkspaceToolbar
          area="版本工作台"
          context={route.open ? '工作区设置' : undefined}
          details={false}
          onHome={() => route.close(false)}
          onSearch={vi.fn()}
          loaded
          settingsOpen={route.open}
          onSettings={route.toggle}
        />
        {route.open ? (
          <WorkspaceSettingsPage
            section={route.section}
            onSection={route.openSection}
            onBack={() => route.close()}
            onError={vi.fn()}
          />
        ) : (
          <p>工作区内容视图</p>
        )}
      </div>
    </SidebarProvider>
  )
}

describe('Unified Workspace Settings & Single Toolbar Gear (browser)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  })

  test('opens unified settings from single gear link, switches tabs/theme, and closes on Escape', async () => {
    await page.viewport(1280, 800)
    vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue('MacIntel')
    await render(<UnifiedSettingsHarness />)

    const gearBtn = page.getByRole('link', { name: '工作区设置 (⌘,)' })
    await expect.element(gearBtn).toBeVisible()
    await expect.element(page.getByRole('link', { name: 'AI 设置' })).not.toBeInTheDocument()
    await expect.element(page.getByRole('link', { name: '网页读取' })).not.toBeInTheDocument()

    await gearBtn.click()
    await expect.element(page.getByRole('heading', { name: '工作区设置' })).toBeVisible()
    expect(page.getByText('页面视图母版').elements().length).toBe(0)

    const lightCard = page.getByRole('radio', { name: /GitHub 亮色/ })
    await lightCard.click()
    expect(document.documentElement.dataset.theme).toBe('light')

    const mist = page.getByRole('radio', { name: /雾白亮色/ })
    await mist.click()
    expect(document.documentElement.dataset.palette).toBe('mist-light')
    await expect.element(mist).toHaveAttribute('aria-checked', 'true')
    await expect.element(lightCard).toHaveAttribute('aria-checked', 'false')
    const pair = JSON.parse(localStorage.getItem('railmark.theme-collection.v1')!)
    expect(pair.lightThemeId).toBe('mist-light')
    await lightCard.click()
    expect(document.documentElement.dataset.palette).toBe('github-light')

    const darkCard = page.getByRole('radio', { name: /Linear 暗色/ })
    await darkCard.click()
    expect(document.documentElement.dataset.theme).toBe('dark')
    const mistDark = page.getByRole('radio', { name: /雾黑暗色/ })
    await mistDark.click()
    await expect.element(mistDark).toHaveAttribute('aria-checked', 'true')
    await expect.element(darkCard).toHaveAttribute('aria-checked', 'false')
    expect(document.documentElement.dataset.palette).toBe('mist-dark')
    expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark')
    await mist.click()
    await page.getByRole('radio', { name: /跟随系统/ }).click()
    expect(JSON.parse(localStorage.getItem('railmark.theme-collection.v1')!)).toEqual({
      lightThemeId: 'mist-light', darkThemeId: 'mist-dark',
    })
    await mistDark.click()
    await page.screenshot({ path: '../../.vitest/review/appearance-mist-dark.png' })

    await page.getByRole('tab', { name: 'AI 与模型' }).click()
    await expect.element(page.getByText('轨道二 · 本地 Agent Runner')).toBeVisible()
    expect(window.location.hash).toBe('#/settings/ai')
    expect(page.getByRole('region', { name: '网页读取设置' }).elements()).toHaveLength(0)
    await page.getByRole('tab', { name: '能力中心' }).click()
    expect(window.location.hash).toBe('#/settings/capabilities')
    await expect.element(page.getByText('请在桌面端检测和管理本机工具。')).toBeVisible()
    await expect.element(page.getByRole('button', { name: '添加目标' })).not.toBeInTheDocument()
    await page.getByRole('button', { name: '网页读取设置' }).click()
    expect(window.location.hash).toBe('#/settings/browser')
    await expect.element(page.getByRole('region', { name: '网页读取设置' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: '重新检测' })).toBeDisabled()
    await page.getByRole('button', { name: '返回能力中心' }).click()
    expect(window.location.hash).toBe('#/settings/capabilities')

    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByText('工作区内容视图')).toBeVisible()
    await expect.element(gearBtn).toHaveFocus()
  })

  test('legacy browser detail and all four categories stay accessible at 360px in English', async () => {
    await page.viewport(360, 760)
    window.history.replaceState(null, '', '#/settings/browser')
    setAppLocale('en-US')
    try {
      await render(<UnifiedSettingsHarness />)
      await expect.element(page.getByRole('tab', { name: 'Capability center' })).toHaveAttribute('aria-selected', 'true')
      await expect.element(page.getByText('Ego Lite', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Back to capability center' }).click()
      await expect.element(page.getByText('Use the desktop app to detect and manage local tools.')).toBeVisible()
      expect(page.getByRole('tab').elements()).toHaveLength(4)
      const settings = document.querySelector('section[aria-labelledby="workspace-settings-heading"]')!
      expect(settings.scrollWidth).toBeLessThanOrEqual(settings.clientWidth)
      await userEvent.keyboard('{Escape}')
      await expect.element(page.getByText('工作区内容视图')).toBeVisible()
      expect(window.location.hash).toBe('')
    } finally {
      setAppLocale('zh-CN')
    }
  })

  test('desktop WorkspaceHeaderProvider lifts 4 settings tabs and back button into top header while suppressing workspace slots', async () => {
    await page.viewport(1280, 800)
    function DesktopHeaderHarness() {
      const route = useWorkspaceSettingsRoute()
      return (
        <SidebarProvider>
          <WorkspaceHeaderProvider settingsOpen={route.open}>
            <div className="w-full min-w-0">
              <WorkspaceToolbar
                area={route.open ? '工作区设置' : '版本工作台'}
                details={false}
                onHome={() => route.close(false)}
                onSearch={vi.fn()}
                loaded
                settingsOpen={route.open}
                onSettings={route.toggle}
              />
              <WorkspaceHeaderSlot tabs={<span data-testid="bg-ws-tab">背景页标签</span>} actions={<button type="button">背景动作</button>} />
              {route.open && (
                <WorkspaceSettingsPage
                  section={route.section}
                  onSection={route.openSection}
                  onBack={() => route.close()}
                  onError={vi.fn()}
                />
              )}
            </div>
          </WorkspaceHeaderProvider>
        </SidebarProvider>
      )
    }
    await render(<DesktopHeaderHarness />)
    const header = page.getByRole('banner')
    await expect.element(header.getByText('背景页标签')).toBeVisible()
    await page.getByRole('link', { name: /工作区设置/ }).click()
    await expect.element(header.getByRole('tab', { name: '外观与主题' })).toBeVisible()
    await expect.element(header.getByRole('tab', { name: 'AI 与模型' })).toBeVisible()
    await expect.element(header.getByRole('tab', { name: '能力中心' })).toBeVisible()
    await expect.element(header.getByRole('tab', { name: '协作与通知' })).toBeVisible()
    await expect.element(header.getByRole('button', { name: '返回工作区' })).toBeVisible()
    await expect.element(header.getByText('背景页标签')).not.toBeInTheDocument()
    await expect.element(header.getByRole('button', { name: '背景动作' })).not.toBeInTheDocument()
    await header.getByRole('tab', { name: 'AI 与模型' }).click()
    await expect.element(page.getByText('轨道二 · 本地 Agent Runner')).toBeVisible()
    await header.getByRole('button', { name: '返回工作区' }).click()
    await expect.element(header.getByText('背景页标签')).toBeVisible()
  })
})
