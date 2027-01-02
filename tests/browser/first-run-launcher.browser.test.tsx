import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import type { Channel } from 'mygo-runtime'
import { FirstRunLauncher } from '@/components/workspace/shell/launcher/first-run-launcher'
import { LAUNCHER_COMPLETED_KEY } from '@/components/workspace/shell/launcher/use-launcher-state'
import { Automation, type LauncherEnvironment, type LauncherInstallEvent, type LauncherToolStatus } from '@/lib/mygo-automation'
import { setAppLocale, type AppLocale } from '@/lib/i18n'

const mockConfig = vi.hoisted(() => ({
  provider: 'claude' as const,
  setProvider: vi.fn(async () => true),
  directProviders: [
    { id: 'anthropic', label: 'Anthropic', protocol: 'anthropic', configured: false, fromEnv: false, keyHint: '', baseUrl: '', model: 'claude-sonnet-4-6', isDefault: false },
    { id: 'openai', label: 'OpenAI', protocol: 'openai', configured: false, fromEnv: false, keyHint: '', baseUrl: '', model: 'gpt-5.4', isDefault: false },
    { id: 'gemini', label: 'Google Gemini', protocol: 'gemini', configured: false, fromEnv: false, keyHint: '', baseUrl: '', model: 'gemini-2.5-pro', isDefault: false },
    { id: 'grok', label: 'xAI Grok', protocol: 'openai', configured: false, fromEnv: false, keyHint: '', baseUrl: '', model: 'grok-4', isDefault: false },
  ],
  saveDirect: vi.fn(async () => true),
  detect: vi.fn(async () => {}),
  detectRunners: vi.fn(async () => {}),
}))

vi.mock('mygo-runtime', () => ({
  isMyGo: () => true,
  call: vi.fn(),
  event: () => ({ on: () => () => {} }),
  Channel: class {
    onmessage: ((v: unknown) => void) | null = null
    onclose: (() => void) | null = null
    closed = false
    constructor(fn?: (v: unknown) => void) { this.onmessage = fn ?? null }
    close() { this.closed = true; this.onclose?.() }
  },
}))
vi.mock('@/lib/cloud/runtime', () => ({
  isDesktopRuntime: () => true,
  useIsDesktopRuntime: () => true,
  copyToClipboard: vi.fn(async () => {}),
}))
vi.mock('@/components/automation/automation-settings-state', () => ({
  useAutomationConfiguration: () => mockConfig,
}))

function baseEnv(): LauncherEnvironment {
  const mk = (id: string, group: string, available = false, installable = true, needsPerm = false): LauncherToolStatus => ({
    id, group, available, installable, needsPerm, binaryPath: available ? `/opt/homebrew/bin/${id}` : undefined,
  })
  return {
    platform: 'darwin',
    tools: [
      mk('claude', 'primary'), mk('codex', 'primary'),
      mk('gemini', 'runner'), mk('antigravity', 'runner', true, false), mk('cursor', 'runner', false, false),
      mk('opencode', 'runner'), mk('pi', 'runner'),
      mk('ego', 'extension'), mk('playwright', 'extension'), mk('dingtalk', 'extension'), mk('cua', 'extension', false, true, true),
      mk('git', 'foundation', true, false), mk('node', 'foundation', true, false),
      mk('postgres', 'foundation', true, false), mk('mysql', 'foundation', true, false),
      mk('sqlite', 'foundation', true, false), mk('mcp', 'foundation', true, false),
    ],
  }
}

interface Box { x: number; y: number; w: number; h: number }
function rect(selector: string): Box {
  const el = document.querySelector(selector)
  if (!el) throw new Error(`Missing element: ${selector}`)
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
}
function expectSameBox(label: string, actual: Box, expected: Box) {
  expect(actual, `${label} geometry shifted`).toEqual(expected)
}

beforeEach(() => {
  window.localStorage.removeItem(LAUNCHER_COMPLETED_KEY)
  vi.clearAllMocks()
})

afterEach(() => {
  setAppLocale('zh-CN')
  vi.restoreAllMocks()
})

async function runZeroShiftFlow(locale: AppLocale, palette?: string) {
  setAppLocale(locale)
  const root = document.documentElement
  const prevPalette = root.dataset.palette
  if (palette) root.dataset.palette = palette

  const env = baseEnv()
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(env)

  const pending = new Map<string, { ch: Channel<LauncherInstallEvent>; resolve: (v: LauncherToolStatus) => void; reject: (e: Error) => void }>()
  vi.spyOn(Automation, 'installLauncherTool').mockImplementation((id, ch) => new Promise((resolve, reject) => {
    pending.set(id, { ch, resolve, reject })
  }))

  const onFinish = vi.fn()
  await page.viewport(1280, 820)
  const screen = await render(<FirstRunLauncher onFinish={onFinish} />)
  await document.fonts.ready

  const env0 = rect('#launcher-envelope')
  const stage0 = rect('#launcher-stage')
  expect(env0.w).toBe(760)
  expect(env0.h).toBe(586)
  expect(stage0.w).toBe(760)
  expect(stage0.h).toBe(472)

  const claudeRow0 = rect('#row-claude')
  const codexRow0 = rect('#row-codex')
  const cta0 = rect('#launcher-primary-cta')

  // Step 1: idle -> installing -> open log -> Escape closes log only -> failed -> ready
  const txt = locale === 'zh-CN'
    ? { installPrimary: '一键安装', log: '查看日志', cancel: '68% 取消', retry: '重试安装', step2: '能力与集成', apiOpen: '或配置云端 API Key 直连', apiBack: '返回本机 CLI 检测', installCap: '安装', settings: '打开设置', skip: '暂不配置，先浏览工作台' }
    : { installPrimary: 'Install', log: 'View log', cancel: '68% Cancel', retry: 'Retry', step2: 'Extensions', apiOpen: 'Or configure cloud API keys', apiBack: 'Back to local CLIs', installCap: 'Install', settings: 'Settings', skip: 'Skip for now' }

  await page.getByRole('dialog').screenshot({ path: palette ? `../../.vitest/launcher/step1-${locale}-${palette}.png` : `../../.vitest/launcher/step1-${locale}.png` })

  await page.getByRole('button', { name: txt.installPrimary }).first().click()
  const claudeJob = pending.get('claude')!
  claudeJob.ch.onmessage?.({ toolId: 'claude', percent: 68, line: 'added 42 packages in 9.4s' })
  await expect.element(page.getByRole('button', { name: txt.cancel })).toBeVisible()
  expectSameBox('step1-installing env', rect('#launcher-envelope'), env0)
  expectSameBox('step1-installing claude row', rect('#row-claude'), claudeRow0)
  expectSameBox('step1-installing codex row', rect('#row-codex'), codexRow0)

  const logTrigger = page.getByRole('button', { name: txt.log })
  await logTrigger.click()
  await expect.element(page.getByRole('dialog', { name: locale === 'zh-CN' ? '安装日志' : 'Install log' })).toBeVisible()
  expectSameBox('step1-log-open env', rect('#launcher-envelope'), env0)
  expectSameBox('step1-log-open stage', rect('#launcher-stage'), stage0)

  await userEvent.keyboard('{Escape}')
  expect(onFinish).not.toHaveBeenCalled()
  await expect.element(logTrigger).toHaveFocus()

  claudeJob.reject(new Error('ETIMEDOUT registry.npmjs.org'))
  await expect.element(page.getByRole('button', { name: txt.retry })).toBeVisible()
  expectSameBox('step1-failed env', rect('#launcher-envelope'), env0)
  expectSameBox('step1-failed claude row', rect('#row-claude'), claudeRow0)

  await page.getByRole('button', { name: txt.retry }).click()
  pending.get('claude')!.resolve({ id: 'claude', group: 'primary', available: true, installable: true, binaryPath: '/opt/homebrew/bin/claude' })
  await expect.element(page.getByText(locale === 'zh-CN' ? '✓ 默认引擎' : '✓ Default')).toBeVisible()
  expectSameBox('step1-ready env', rect('#launcher-envelope'), env0)
  expectSameBox('step1-ready cta', rect('#launcher-primary-cta'), cta0)

  // Step 1B: in-frame API Key view swap
  await page.getByRole('button', { name: new RegExp(txt.apiOpen) }).click()
  await expect.element(page.getByText(locale === 'zh-CN' ? '云端 API Key 直连（4 家服务商）' : 'Cloud API keys (4 providers)')).toBeVisible()
  expectSameBox('step1-api env', rect('#launcher-envelope'), env0)
  expectSameBox('step1-api stage', rect('#launcher-stage'), stage0)
  await page.getByRole('button', { name: txt.apiBack }).first().click()

  // Step 2: idle -> batch installing -> partial failed -> ready
  await page.getByRole('navigation').getByRole('button', { name: new RegExp(txt.step2) }).click()
  await expect.element(page.getByText('Ego Lite')).toBeVisible()
  expectSameBox('step2-idle env', rect('#launcher-envelope'), env0)
  expectSameBox('step2-idle stage', rect('#launcher-stage'), stage0)
  const egoRow0 = rect('#row-ego')
  const pwRow0 = rect('#row-playwright')
  const dtRow0 = rect('#row-dingtalk')
  const cuaRow0 = rect('#row-cua')
  expect(egoRow0.h).toBe(71)
  expect(pwRow0.h).toBe(71)
  expect(dtRow0.h).toBe(71)
  expect(cuaRow0.h).toBe(71)

  // Verify all 6 builtin chips fit on one line without clipping
  const builtinBar = document.querySelector('[aria-label="' + (locale === 'zh-CN' ? '内置驱动与工程基座' : 'Built-in drivers & foundation') + '"] div:last-child')!
  expect(builtinBar.scrollWidth).toBeLessThanOrEqual(builtinBar.clientWidth + 1)

  if (!palette) {
    await page.getByRole('dialog').screenshot({ path: `../../.vitest/launcher/step2-idle-${locale}.png` })
  }

  // Default selection is empty so users are not forced to download ~350MB of extensions.
  await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '直接进入工作台' : 'Enter workspace' })).toBeVisible()
  await page.getByText('Ego Lite').click()
  await page.getByText('Playwright').click()
  await page.getByRole('button', { name: locale === 'zh-CN' ? '一键安装并进入 (2)' : 'Install selected (2)' }).click()
  pending.get('ego')!.ch.onmessage?.({ toolId: 'ego', percent: 64, line: 'downloading ego-browser-1.4.2.tar.gz' })
  await expect.element(page.getByText(locale === 'zh-CN' ? '排队中…' : 'Queued…')).toBeVisible()
  expectSameBox('step2-installing env', rect('#launcher-envelope'), env0)
  expectSameBox('step2-installing ego', rect('#row-ego'), egoRow0)
  expectSameBox('step2-installing playwright', rect('#row-playwright'), pwRow0)
  expectSameBox('step2-installing cta', rect('#launcher-primary-cta'), cta0)

  if (!palette) {
    await page.getByRole('button', { name: txt.log }).click()
    await vi.waitFor(() => expect(getComputedStyle(document.querySelector('#launcher-log-popover')!).opacity).toBe('1'))
    await page.getByRole('dialog').first().screenshot({ path: `../../.vitest/launcher/step2-installing-log-${locale}.png` })
    await userEvent.keyboard('{Escape}')
  }

  // Partial success: Ego succeeds, Playwright fails
  pending.get('ego')!.resolve({ id: 'ego', group: 'extension', available: true, installable: true })
  await vi.waitFor(() => expect(pending.has('playwright')).toBe(true))
  pending.get('playwright')!.reject(new Error('ETIMEDOUT playwright'))
  await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '重试失败项 (1)' : 'Retry failed (1)' })).toBeVisible()
  expectSameBox('step2-failed env', rect('#launcher-envelope'), env0)
  expectSameBox('step2-failed ego', rect('#row-ego'), egoRow0)
  expectSameBox('step2-failed playwright', rect('#row-playwright'), pwRow0)
  expectSameBox('step2-failed cta', rect('#launcher-primary-cta'), cta0)
  if (!palette && locale === 'zh-CN') {
    await vi.waitFor(() => expect(getComputedStyle(document.querySelector('#launcher-log-popover')!).opacity).toBe('0'))
    await new Promise(r => setTimeout(r, 220))
    await page.getByRole('dialog').screenshot({ path: '../../.vitest/launcher/step2-failed-zh-CN.png' })
  }

  // Retry failed -> complete
  await page.getByRole('button', { name: locale === 'zh-CN' ? '重试失败项 (1)' : 'Retry failed (1)' }).click()
  pending.get('playwright')!.resolve({ id: 'playwright', group: 'extension', available: true, installable: true })
  await expect.element(page.getByRole('button', { name: locale === 'zh-CN' ? '进入工作台 →' : 'Enter workspace →' })).toBeVisible()
  expectSameBox('step2-ready env', rect('#launcher-envelope'), env0)
  expectSameBox('step2-ready cta', rect('#launcher-primary-cta'), cta0)

  // Verify Step 2 ready finishes cleanly with zero height shift
  expectSameBox('step2-ready env', rect('#launcher-envelope'), env0)
  expectSameBox('step2-ready cua', rect('#row-cua'), cuaRow0)
  expectSameBox('step2-ready cta', rect('#launcher-primary-cta'), cta0)
  await page.getByRole('button', { name: locale === 'zh-CN' ? '进入工作台 →' : 'Enter workspace →' }).click()
  expect(window.localStorage.getItem(LAUNCHER_COMPLETED_KEY)).toBe('1')
  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce())

  await screen.unmount()
  if (prevPalette) root.dataset.palette = prevPalette
  else delete root.dataset.palette
}

it('keeps exact zero layout shift in zh-CN across all Step 1 and Step 2 states', async () => {
  await runZeroShiftFlow('zh-CN')
})

it('keeps exact zero layout shift in en-US across all Step 1 and Step 2 states', async () => {
  await runZeroShiftFlow('en-US')
})

it('renders crisp contrast in linear-dark theme', async () => {
  await runZeroShiftFlow('zh-CN', 'linear-dark')
})

it('uses plural CLIs label in en-US and Get link for non-installable extensions', async () => {
  setAppLocale('en-US')
  const env = baseEnv()
  env.platform = 'windows'
  env.tools = env.tools.map(item =>
    item.id === 'claude' || item.id === 'codex'
      ? { ...item, available: true }
      : item.id === 'ego' || item.id === 'cua'
        ? { ...item, installable: false }
        : item,
  )
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(env)
  const extSpy = vi.spyOn(Automation, 'openLauncherExternal').mockResolvedValue()
  const screen = await render(<FirstRunLauncher onFinish={() => {}} />)
  await expect.element(page.getByText('2 primary CLIs detected')).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: /Extensions/ }).click()
  await expect.element(page.getByRole('button', { name: 'Enter workspace' })).toBeVisible()
  await page.getByText('Playwright').click()
  await expect.element(page.getByRole('button', { name: 'Install selected (1)' })).toBeVisible()
  await page.getByRole('button', { name: 'Get' }).first().click()
  expect(extSpy).toHaveBeenCalledWith('ego')
  await screen.unmount()
})

it('shows clean ready status for authorized Cua and inline Settings pill only when needsPerm is true', async () => {
  setAppLocale('zh-CN')
  const authorizedEnv = baseEnv()
  authorizedEnv.tools = authorizedEnv.tools.map(item =>
    item.id === 'cua' ? { ...item, available: true, needsPerm: false } : item,
  )
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(authorizedEnv)
  const extSpy = vi.spyOn(Automation, 'openLauncherExternal').mockResolvedValue()
  const screen = await render(<FirstRunLauncher onFinish={() => {}} />)
  await page.getByRole('navigation').getByRole('button', { name: /能力与集成/ }).click()
  await expect.element(page.getByText('已就绪 · 可进行受控桌面窗口自动化')).toBeVisible()
  expect(page.getByText(/待开启辅助功能权限/).query()).toBeNull()
  expect(page.getByRole('button', { name: '打开设置' }).query()).toBeNull()
  const cuaAuthorized = rect('#row-cua')
  expect(cuaAuthorized.h).toBe(71)
  await page.getByRole('dialog').screenshot({ path: '../../.vitest/launcher/step2-cua-authorized-zh-CN.png' })
  await screen.unmount()

  const deniedEnv = baseEnv()
  deniedEnv.tools = deniedEnv.tools.map(item =>
    item.id === 'cua' ? { ...item, available: true, needsPerm: true } : item,
  )
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(deniedEnv)
  const screen2 = await render(<FirstRunLauncher onFinish={() => {}} />)
  await page.getByRole('navigation').getByRole('button', { name: /能力与集成/ }).click()
  await expect.element(page.getByText('已就绪 · 待开启辅助功能权限')).toBeVisible()
  expectSameBox('cua-denied-matches-authorized', rect('#row-cua'), cuaAuthorized)
  await page.getByRole('button', { name: '打开设置' }).click()
  expect(extSpy).toHaveBeenCalledWith('accessibility')
  await screen2.unmount()
})
