import { beforeEach, it, expect, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { AgentBinding, KickoffNotice } from '@/components/workspace/kickoff/agent-binding'
import { Automation } from '@/lib/mygo-automation'
import { setAppLocale } from '@/lib/i18n'
import { ask, bindAgent, bindingFor, kickoffWaitSeconds } from '@/lib/kickoff/agent'
import { draftFor } from '@/lib/kickoff/draft'
import { kickoffScope } from '@/lib/kickoff/storage'

const settings = vi.hoisted(() => ({
  capabilities: {
    providers: [
      { id: 'codex', available: true },
      { id: 'claude', available: true },
      { id: 'other', available: true },
    ],
  },
  directProviders: [
    { id: 'gemini', label: 'Google Gemini', model: 'gemini-2.5-pro', configured: true },
    { id: 'custom', label: 'Other API', model: 'unconfigured', configured: false },
  ],
  detect: vi.fn(),
  loadDirect: vi.fn(),
  detecting: false,
  loadingDirect: false,
}))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => true, useIsDesktopRuntime: () => true }))
vi.mock('@/components/automation/automation-settings-state', () => ({
  useAutomationConfiguration: () => settings,
}))

beforeEach(() => {
  settings.detecting = settings.loadingDirect = false
  settings.capabilities.providers[0].available = true
  settings.directProviders[0].model = 'gemini-2.5-pro'
})

it('requires an explicit successful Agent verification and keeps drafts separate from credentials', async () => {
  const scope = kickoffScope()
  let fail!: (reason: Error) => void
  const call = vi
    .spyOn(Automation, 'kickoffTurn')
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject
        }),
    )
    .mockResolvedValueOnce('a'.repeat(64))
  const open = vi.fn()
  const screen = await render(
    <>
      <KickoffNotice open={open} />
      <AgentBinding />
    </>,
  )
  await expect(ask(scope, draftFor('hello'), 'clarify')).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  await page.getByRole('button', { name: '绑定 Agent', exact: true }).click()
  expect(open).toHaveBeenCalled()
  const codex = page.getByRole('radio', { name: /Codex/ })
  const claude = page.getByRole('radio', { name: /Claude Code/ })
  const bind = page.getByRole('button', { name: '验证并绑定' })
  // First available option is preselected automatically so users don't face a blank radio group.
  await expect.element(codex).toBeChecked()
  await expect.element(bind).toBeEnabled()
  expect(call).not.toHaveBeenCalled()
  await bind.click()
  await expect.element(page.getByRole('button', { name: '正在验证…' })).toBeDisabled()
  await expect.element(page.getByRole('button', { name: '重新检测' })).toBeDisabled()
  await expect.element(claude).toBeDisabled()
  await expect.element(page.getByText(/正在等待 Codex/)).toBeVisible()
  fail(new Error('请登录'))
  await expect.element(page.getByText('请登录')).toBeVisible()
  await page.getByText('Claude Code').click()
  await expect.element(claude).toBeChecked()
  await expect.element(page.getByText('请登录')).not.toBeInTheDocument()
  await bind.click()
  await expect.element(page.getByText(/验证通过，已绑定 · Claude Code/)).toBeVisible()
  expect(call.mock.calls).toEqual([
    ['codex', '', ''],
    ['claude', '', ''],
  ])
  await page.getByText('Codex').click()
  await expect.element(page.getByText('当前绑定 · Claude Code')).toBeVisible()
  call.mockRejectedValueOnce(new Error('验证超时'))
  await bind.click()
  await expect.element(page.getByText('验证超时')).toBeVisible()
  await expect.element(page.getByText(/保留原绑定 · Claude Code/)).toBeVisible()
  await expect.element(page.getByRole('button', { name: '重试验证' })).toBeEnabled()
  await page.getByRole('region').screenshot({ path: '../../.vitest/kickoff/binding-retry.png' })
  expect(bindingFor(scope)?.provider).toBe('claude')
  await screen.unmount()
  await render(<KickoffNotice open={open} />)
  await expect.element(page.getByRole('button', { name: '绑定 Agent', exact: true })).not.toBeInTheDocument()
  call.mockRejectedValueOnce(new Error('expired'))
  await expect(ask(scope, draftFor('hello'), 'clarify')).rejects.toThrow()
  await expect.element(page.getByRole('button', { name: '绑定 Agent', exact: true })).toBeVisible()
})

it('rechecks availability, then retries only the selected configured API without changing the previous link early', async () => {
  const scope = kickoffScope()
  const call = vi.spyOn(Automation, 'kickoffTurn').mockResolvedValueOnce('a'.repeat(64))
  await bindAgent('codex', scope)
  call.mockClear()
  const screen = await render(<AgentBinding />)
  await expect.element(page.getByRole('radio', { name: /Codex/ })).toBeChecked()
  expect(page.getByRole('radio').elements()).toHaveLength(3)
  await expect.element(page.getByText('Other API')).not.toBeInTheDocument()
  const header = page.getByRole('heading', { name: '需求助手' }).element().parentElement!
  const height = header.offsetHeight
  await page.getByRole('button', { name: '重新检测' }).click()
  expect(settings.detect).toHaveBeenCalledOnce()
  expect(settings.loadDirect).toHaveBeenCalledOnce()
  settings.loadingDirect = true
  await screen.rerender(<AgentBinding />)
  await expect.element(page.getByRole('button', { name: '检测中…' })).toBeDisabled()
  await expect.element(page.getByRole('button', { name: '重新验证' })).toBeDisabled()
  expect(header.offsetHeight).toBe(height)
  settings.loadingDirect = false
  await screen.rerender(<AgentBinding />)
  await expect.element(page.getByText('检测完成，当前绑定 · Codex')).toBeVisible()
  await page.getByText('API · gemini-2.5-pro').click()
  await expect.element(page.getByRole('radio', { name: /Google Gemini/ })).toBeChecked()
  expect(call).not.toHaveBeenCalled()
  call.mockRejectedValueOnce(new Error('验证超时')).mockResolvedValueOnce('b'.repeat(64))
  await page.getByRole('button', { name: '验证并绑定' }).click()
  await expect.element(page.getByText('保留原绑定 · Codex')).toBeVisible()
  expect(bindingFor(scope)?.provider).toBe('codex')
  await page.getByRole('button', { name: '重试验证' }).click()
  await expect.element(page.getByText('验证通过，已绑定 · Google Gemini')).toBeVisible()
  expect(bindingFor(scope)?.provider).toBe('api:gemini')
  expect(call.mock.calls).toEqual([['api:gemini', '', ''], ['api:gemini', '', '']])
})

it('keeps the previous Agent when closing the panel before a successful reply', async () => {
  const scope = kickoffScope()
  let finish!: (value: string) => void
  vi.spyOn(Automation, 'kickoffTurn')
    .mockResolvedValueOnce('a'.repeat(64))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await bindAgent('codex', scope)
  const screen = await render(<AgentBinding />)
  await page.getByText('Claude Code').click()
  await page.getByRole('button', { name: '验证并绑定' }).click()
  await expect.element(page.getByText(/正在等待 Claude Code/)).toBeVisible()
  expect(bindingFor(scope)?.provider).toBe('codex')
  await page.getByRole('region').screenshot({ path: '../../.vitest/kickoff/binding-pending.png' })
  await screen.unmount()
  finish('b'.repeat(64))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(bindingFor(scope)?.provider).toBe('codex')
})

it('disables verification when a previously linked CLI disappears on recheck', async () => {
  const scope = kickoffScope()
  const call = vi.spyOn(Automation, 'kickoffTurn').mockResolvedValueOnce('a'.repeat(64))
  await bindAgent('codex', scope)
  const screen = await render(<AgentBinding />)
  await page.getByRole('button', { name: '重新检测' }).click()
  settings.capabilities.providers[0].available = false
  await screen.rerender(<AgentBinding />)
  await expect.element(page.getByRole('radio', { name: /Codex/ })).not.toBeInTheDocument()
  await expect.element(page.getByRole('button', { name: '验证并绑定' })).toBeDisabled()
  await expect.element(page.getByText('原 Agent 已不可用，请重新选择。')).toBeVisible()
  expect(bindingFor(scope)?.provider).toBe('codex')
  expect(call).toHaveBeenCalledOnce()
})

it('keeps the provider cards usable in a narrow assistant and in wide settings', async () => {
  const root = document.documentElement
  const original = root.dataset.palette
  try {
    await page.viewport(1328, 820)
    vi.spyOn(Automation, 'kickoffTurn').mockResolvedValueOnce('a'.repeat(64))
    await bindAgent('codex', kickoffScope())
    for (const [width, palette, locale] of [
      [930, 'github-light', 'zh-CN'],
      [310, 'linear-dark', 'zh-CN'],
      [310, 'github-light', 'en-US'],
      [240, 'linear-dark', 'en-US'],
    ] as const) {
      root.dataset.palette = palette
      setAppLocale(locale)
      if (width === 240) settings.directProviders[0].model = 'very-long-model-name'.repeat(4)
      const screen = await render(<div style={{ width }}><AgentBinding /></div>)
      const region = page.getByRole('region')
      await document.fonts.ready
      // HeroUI positions its dot absolutely. Its containing block must be the control at every width.
      const dots = region.element().querySelectorAll('[data-slot="radio-indicator"]')
      expect(dots).toHaveLength(3)
      for (const dot of dots) {
        const control = dot.parentElement!.getBoundingClientRect()
        const marker = dot.getBoundingClientRect()
        expect(marker.width).toBeLessThanOrEqual(control.width)
        expect(marker.height).toBeLessThanOrEqual(control.height)
      }
      const codex = page.getByText('Codex', { exact: true }).element().getBoundingClientRect()
      const claude = page.getByText('Claude Code').element().getBoundingClientRect()
      if (width === 930) expect(codex.top).toBe(claude.top)
      else expect(codex.bottom).toBeLessThan(claude.top)
      expect(region.element().scrollWidth).toBeLessThanOrEqual(width)
      await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '重新验证' : 'Verify again' })).toBeEnabled()
      await region.screenshot({ path: `../../.vitest/kickoff/binding-${width}-${locale}.png` })
      await screen.unmount()
    }
  } finally {
    setAppLocale('zh-CN')
    if (original) root.dataset.palette = original
    else delete root.dataset.palette
  }
})

it('ignores late bridge replies after timeout and keeps the newer selection', async () => {
  const scope = kickoffScope()
  let finish!: (value: string) => void
  vi.spyOn(Automation, 'kickoffTurn')
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    .mockResolvedValueOnce('b'.repeat(64))
  vi.useFakeTimers()
  try {
    const expired = expect(bindAgent('codex', scope)).rejects.toThrow(/未返回验证结果/)
    await vi.advanceTimersByTimeAsync(kickoffWaitSeconds * 1000 + 1)
    await expired
    expect(bindingFor(scope)).toBeUndefined()
    await bindAgent('claude', scope)
    finish('a'.repeat(64))
    await vi.runAllTimersAsync()
    expect(bindingFor(scope)?.provider).toBe('claude')
  } finally {
    vi.useRealTimers()
  }
})

it('accepts a slow successful cold start beyond the former 45-second limit exactly once', async () => {
  const scope = kickoffScope()
  const call = vi.spyOn(Automation, 'kickoffTurn').mockImplementationOnce(
    () => new Promise(resolve => window.setTimeout(() => resolve('d'.repeat(64)), 58000)),
  )
  vi.useFakeTimers()
  try {
    const verifying = bindAgent('codex', scope)
    await vi.advanceTimersByTimeAsync(45001)
    expect(bindingFor(scope)).toBeUndefined()
    await vi.advanceTimersByTimeAsync(13000)
    await verifying
    expect(bindingFor(scope)?.provider).toBe('codex')
    expect(call).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

it('lets the user stop waiting for a slow verification without replacing the existing binding', async () => {
  const scope = kickoffScope()
  let finish!: (value: string) => void
  const call = vi.spyOn(Automation, 'kickoffTurn')
    .mockResolvedValueOnce('a'.repeat(64))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await bindAgent('claude', scope)
  await render(<AgentBinding />)
  await page.getByText('Codex', { exact: true }).click()
  const stop = page.getByRole('button', { name: '停止等待' })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await page.getByRole('button', { name: '验证并绑定' }).click()
    await vi.advanceTimersByTimeAsync(19999)
    expect(stop.query()).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
  } finally {
    vi.useRealTimers()
  }
  await stop.click()
  await expect.element(page.getByText('当前绑定 · Claude Code')).toBeVisible()
  finish('b'.repeat(64))
  await new Promise(resolve => window.setTimeout(resolve, 0))
  expect(bindingFor(scope)).toEqual({ provider: 'claude', ref: 'a'.repeat(64) })
  expect(call).toHaveBeenCalledTimes(2)
})
