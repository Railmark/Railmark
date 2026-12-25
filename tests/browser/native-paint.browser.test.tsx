import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { ThemeSync } from '@/components/ui/theme-sync'

vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
vi.mock('@/lib/mygo', () => ({ Desk: { appearance: async () => 'system', appIcon: async () => 'dark' } }))

it('paints a hidden native workspace even when WKWebView suspends the animation timeline at zero', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const { unmount } = await render(<ThemeSync><div className="rm-enter">业务工作区</div></ThemeSync>)
  try {
    const view = document.querySelector<HTMLElement>('.rm-enter')!
    for (const animation of view.getAnimations()) {
      animation.pause()
      animation.currentTime = 0
    }
    expect(getComputedStyle(view).opacity).toBe('1')
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(getComputedStyle(view).animationName).toBe(
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 'rm-fade-in' : 'rm-panel-in',
    )
  } finally {
    await unmount()
    visibility.mockRestore()
  }
})
