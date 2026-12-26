import { expect, it, afterEach, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { WorkspaceToolbar } from '@/components/workspace/shell/workspace-toolbar'
import { useLinearShortcuts } from '@/components/workspace/shell/use-linear-shortcuts'
import { SidebarProvider } from '@/components/ui/sidebar-provider'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Detail, seed } from './handoff-fixture'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'

afterEach(() => vi.restoreAllMocks())
it('keeps mixed text readable and reveals an overlay scrollbar without shifting content', async () => {
  await render(<ScrollArea className="h-24 w-64"><div className="h-80">支付 / v1.24</div></ScrollArea>)
  const view = document.querySelector<HTMLElement>('[data-slot=scroll-area-viewport]')!
  expect(view.scrollHeight).toBeGreaterThan(view.clientHeight)
  expect(getComputedStyle(view).fontFamily).toContain('Microsoft YaHei UI')
  const track = document.querySelector<HTMLElement>('[data-slot=scroll-area-scrollbar][data-orientation=vertical]')!
  const width = view.clientWidth
  await userEvent.hover(document.body)
  await expect.poll(() => getComputedStyle(track).opacity).toBe('0')
  await userEvent.hover(view)
  await expect.poll(() => getComputedStyle(track).opacity).toBe('1')
  expect(view.clientWidth).toBe(width)
  expect(view.scrollWidth).toBe(view.clientWidth)
})

it.each([['Win32', 'Ctrl + ', 'Control'], ['MacIntel', '⌘', 'Meta']])('shows matching keys on %s', async (os, mod, key) => {
  const search = vi.fn(), settings = vi.fn()
  vi.spyOn(Navigator.prototype, 'platform', 'get').mockReturnValue(os)
  function Toolbar() {
    useLinearShortcuts({ enabled: true, settingsEnabled: true, view: 'version', versionId: 1,
      onCreateRequirement: vi.fn(), onSearch: search, onSettings: settings })
    return <SidebarProvider><WorkspaceToolbar details={false} loaded onHome={vi.fn()} onSearch={search}
      settingsOpen={false} onSettings={settings} /></SidebarProvider>
  }
  await render(<Toolbar />)
  expect(document.querySelector('[aria-label^="搜索或命令"]')?.getAttribute('aria-label')).toBe('搜索或命令 (' + mod + 'K)')
  expect(document.querySelector('[aria-label^="工作区设置"]')?.getAttribute('aria-label')).toBe('工作区设置 (' + mod + ',)')
  await userEvent.keyboard('{' + key + '>}k,{/' + key + '}')
  expect(search).toHaveBeenCalledTimes(1)
  expect(settings).toHaveBeenCalledTimes(1)
  const overlay = await render(<section role="dialog"><input aria-label="待确认问题" /></section>)
  await page.getByLabelText('待确认问题').click()
  await userEvent.keyboard('{' + key + '>}k,{/' + key + '}')
  expect(search).toHaveBeenCalledTimes(1)
  expect(settings).toHaveBeenCalledTimes(1)
  await overlay.unmount()
})

it('keeps IME Enter, repeats and newlines out of comment submission', async () => {
  const { id } = await seed()
  await render(<Detail />)
  const input = page.getByLabelText('评论内容', { exact: true })
  await input.fill('第一行')
  const node = input.element()
  for (const flags of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { altKey: true }]) {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, ...flags }))
  }
  expect(await WorkspaceAdapter.comments(id)).toHaveLength(0)
  await userEvent.keyboard('{Enter}第二行')
  await expect.element(input).toHaveValue('第一行\n第二行')
  await userEvent.keyboard('{Control>}{Enter}{/Control}')
  await expect.element(input).toHaveValue('')
  expect((await WorkspaceAdapter.comments(id)).map(row => row.body)).toEqual(['第一行\n第二行'])
})
