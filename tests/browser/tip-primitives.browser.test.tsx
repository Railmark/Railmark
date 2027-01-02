import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Toggle } from '@/components/ui/toggle'
import { dismissAllTips, OverflowTip, Tip } from '@/components/ui/tip'

it('keeps OverflowTip silent when text fits and opens rounded tooltip only when truncated', async () => {
  const screen = await render(
    <div style={{ padding: 48, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ width: 260 }}>
        <OverflowTip as="span" data-testid="fit" className="block w-full">
          Short label
        </OverflowTip>
      </div>
      <div style={{ width: 96 }}>
        <OverflowTip as="span" data-testid="clip" className="block w-full">
          我（本地管理员 · 极长用户名用于验证截断提示）
        </OverflowTip>
      </div>
    </div>,
  )

  const fit = page.getByTestId('fit')
  const clip = page.getByTestId('clip')
  expect(fit.element().hasAttribute('title')).toBe(false)
  expect(clip.element().hasAttribute('title')).toBe(false)

  await userEvent.hover(fit.element())
  await new Promise(r => setTimeout(r, 340))
  expect(document.querySelector('[role="tooltip"]')).toBeNull()

  await userEvent.hover(clip.element())
  await vi.waitFor(() => {
    const tip = document.querySelector('[role="tooltip"]')
    expect(tip).not.toBeNull()
    expect(tip!.textContent).toContain('我（本地管理员')
  }, { timeout: 1000 })

  dismissAllTips()
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  }, { timeout: 600 })

  await screen.unmount()
})

it('renders Tip with inline Kbd pill, no native title DOM attr, and supports global dismiss', async () => {
  const screen = await render(
    <div style={{ padding: 48, display: 'flex', gap: 16 }}>
      <Tip content="搜索命令" kbd="⌘K" delay={40}>
        <button type="button" aria-label="搜索">Search</button>
      </Tip>
      <Button type="button" variant="outline" title="关闭抽屉">
        X
      </Button>
      <Toggle title="切换分组">Group</Toggle>
      <Select aria-label="业务线" defaultValue="a">
        <SelectTrigger title="筛选业务线">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a" title="业务线 A 说明">业务线 A</SelectItem>
        </SelectContent>
      </Select>
    </div>,
  )

  expect(document.querySelector('[title]:not([title=""])')).toBeNull()

  const searchBtn = page.getByRole('button', { name: '搜索' })
  await userEvent.hover(searchBtn.element())
  await vi.waitFor(() => {
    const tip = document.querySelector('[role="tooltip"]')
    expect(tip).not.toBeNull()
    expect(tip!.textContent).toContain('搜索命令')
    expect(tip!.textContent).toContain('⌘K')
  }, { timeout: 800 })

  dismissAllTips()
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  }, { timeout: 600 })

  await screen.unmount()
})

it('intercepts Button title as aria-label and never leaks title to DOM', async () => {
  const screen = await render(
    <div style={{ padding: 48 }}>
      <Button type="button" size="icon-sm" title="刷新列表">R</Button>
    </div>,
  )

  const btn = page.getByRole('button', { name: '刷新列表' })
  expect(btn.element().hasAttribute('title')).toBe(false)
  await userEvent.hover(btn.element())
  await vi.waitFor(() => {
    const tip = document.querySelector('[role="tooltip"]')
    expect(tip?.textContent).toContain('刷新列表')
  }, { timeout: 1000 })

  dismissAllTips()
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  }, { timeout: 600 })

  await screen.unmount()
})

it('never injects tabIndex onto non-interactive OverflowTip inside a button', async () => {
  const screen = await render(
    <div style={{ padding: 48 }}>
      <button type="button" id="outer-btn" style={{ width: 120 }}>
        <OverflowTip as="span" data-testid="inner-span" className="block w-full">
          很长很长的风险卡片标题用于验证焦点留在外层按钮
        </OverflowTip>
      </button>
    </div>,
  )

  const span = page.getByTestId('inner-span').element()
  const btn = document.getElementById('outer-btn')!
  expect(span.hasAttribute('tabindex')).toBe(false)
  await userEvent.click(span)
  expect(document.activeElement).toBe(btn)
  await screen.unmount()
})

it('dismisses on click activation, unmounts portal on dismissAllTips even inside hidden/inert container, and blocks reopen', async () => {
  const screen = await render(
    <div id="tip-host" style={{ padding: 48 }}>
      <Tip content="动态与资料" delay={30}>
        <button type="button" id="activity-btn" aria-label="动态与资料">Info</button>
      </Tip>
    </div>,
  )

  const host = document.getElementById('tip-host')!
  const btn = document.getElementById('activity-btn')!
  await userEvent.hover(btn)
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('动态与资料')
  }, { timeout: 600 })

  // Simulate AXPress / programmatic click without pointerdown
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  }, { timeout: 200 })

  // Reopen, then hide + inert container and broadcast dismissAllTips
  await userEvent.unhover(btn)
  await userEvent.hover(btn)
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain('动态与资料')
  }, { timeout: 600 })

  host.hidden = true
  host.setAttribute('inert', '')
  dismissAllTips()
  await vi.waitFor(() => {
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  }, { timeout: 100 })

  // Triggering focus/pointerenter while hidden/inert must not reopen
  btn.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
  btn.dispatchEvent(new FocusEvent('focus', { bubbles: true }))
  await new Promise(r => setTimeout(r, 120))
  expect(document.querySelector('[role="tooltip"]')).toBeNull()

  await screen.unmount()
})
