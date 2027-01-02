import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'
import type { Channel } from 'mygo-runtime'
import { DashboardEmptyState } from '@/components/workspace/dashboard/dashboard-empty-state'
import { FirstRunLauncher } from '@/components/workspace/shell/launcher/first-run-launcher'
import { LAUNCHER_COMPLETED_KEY } from '@/components/workspace/shell/launcher/use-launcher-state'
import { Automation, type LauncherEnvironment, type LauncherInstallEvent, type LauncherToolStatus } from '@/lib/mygo-automation'
import { setAppLocale } from '@/lib/i18n'

const mockConfig = vi.hoisted(() => ({
  provider: 'claude' as const,
  setProvider: vi.fn(async () => true),
  directProviders: [],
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

function makeEnv(allReady = false): LauncherEnvironment {
  const mk = (id: string, group: string, available = allReady, installable = true): LauncherToolStatus => ({
    id, group, available, installable,
  })
  return {
    platform: 'darwin',
    tools: [
      mk('claude', 'primary', true), mk('codex', 'primary', false),
      mk('gemini', 'runner', false), mk('antigravity', 'runner', true, false), mk('cursor', 'runner', false, false),
      mk('opencode', 'runner', false), mk('pi', 'runner', false),
      mk('ego', 'extension'), mk('playwright', 'extension'), mk('dingtalk', 'extension'), mk('cua', 'extension'),
      mk('git', 'foundation', true, false), mk('node', 'foundation', true, false),
      mk('postgres', 'foundation', true, false), mk('mysql', 'foundation', true, false),
      mk('sqlite', 'foundation', true, false), mk('mcp', 'foundation', true, false),
    ],
  }
}

function LiveWorkspaceBehind() {
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1, display: 'flex',
      background: 'var(--background)', color: 'var(--foreground)', padding: 10, gap: 10,
    }}>
      <aside style={{ width: 210, borderRadius: 12, background: 'var(--surface-secondary)', border: '1px solid var(--border-subtle)', padding: 14 }}>
        <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 16 }}>Railmark</div>
        <div style={{ height: 30, borderRadius: 8, background: 'var(--accent-soft)', marginBottom: 8 }} />
        <div style={{ height: 24, borderRadius: 8, background: 'var(--surface-tertiary)', marginBottom: 6, width: '78%' }} />
        <div style={{ height: 24, borderRadius: 8, background: 'var(--surface-tertiary)', width: '64%' }} />
      </aside>
      <main style={{
        flex: 1, borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--border)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        <DashboardEmptyState
          projectCount={0}
          onCreate={() => {}}
          onProjects={() => {}}
          onCreateRequirement={() => {}}
        />
      </main>
    </div>
  )
}

function cleanupExplosions() {
  document.querySelectorAll('canvas[data-launcher-explosion]').forEach(el => el.remove())
}

beforeEach(() => {
  cleanupExplosions()
  window.localStorage.removeItem(LAUNCHER_COMPLETED_KEY)
  delete document.documentElement.dataset.launcherCover
  delete document.documentElement.dataset.palette
  setAppLocale('zh-CN')
  vi.clearAllMocks()
})

afterEach(() => {
  cleanupExplosions()
  delete document.documentElement.dataset.launcherCover
  delete document.documentElement.dataset.palette
  vi.restoreAllMocks()
})

it('triggers 360 center explosion on Enter Workspace (light theme) and reveals DashboardEmptyState', async () => {
  document.documentElement.dataset.palette = 'paper-light'
  await page.viewport(1280, 820)
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(makeEnv(true))
  const onFinish = vi.fn()
  const screen = await render(<><LiveWorkspaceBehind /><FirstRunLauncher onFinish={onFinish} /></>)

  expect(document.documentElement.dataset.launcherCover).toBe('true')
  await page.getByRole('navigation').getByRole('button', { name: /能力与集成/ }).click()
  await page.getByRole('button', { name: '进入工作台 →' }).click()

  expect(window.localStorage.getItem(LAUNCHER_COMPLETED_KEY)).toBe('1')
  const overlay = document.querySelector('#first-run-launcher') as HTMLElement
  expect(overlay.dataset.exitMode).toBe('explode')

  await vi.waitFor(() => {
    expect(document.documentElement.dataset.launcherCover).toBeUndefined()
    expect(document.querySelector('canvas[data-launcher-explosion="true"]')).not.toBeNull()
  }, { timeout: 600 })

  await new Promise(r => setTimeout(r, 95))
  await page.screenshot({ path: '../../.vitest/launcher/explode-mid-light.png' })

  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce(), { timeout: 1500 })
  await screen.unmount()
})

it('renders dramatic linear-dark center explosion over DashboardEmptyState', async () => {
  document.documentElement.dataset.palette = 'linear-dark'
  await page.viewport(1280, 820)
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(makeEnv(false))
  const onFinish = vi.fn()
  const screen = await render(<><LiveWorkspaceBehind /><FirstRunLauncher onFinish={onFinish} /></>)

  await page.getByRole('navigation').getByRole('button', { name: /能力与集成/ }).click()
  await page.getByRole('button', { name: '跳过，直接进入' }).click()

  await vi.waitFor(() => {
    expect(document.querySelector('canvas[data-launcher-explosion="true"]')).not.toBeNull()
  }, { timeout: 600 })
  await new Promise(r => setTimeout(r, 95))
  await page.screenshot({ path: '../../.vitest/launcher/explode-mid-dark.png' })

  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce(), { timeout: 1500 })
  await screen.unmount()
})

it('auto-explodes when batch install finishes cleanly', async () => {
  await page.viewport(1280, 820)
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(makeEnv(false))
  const jobs = new Map<string, (v: LauncherToolStatus) => void>()
  vi.spyOn(Automation, 'installLauncherTool').mockImplementation((id, _ch: Channel<LauncherInstallEvent>) =>
    new Promise(resolve => { jobs.set(id, resolve) }))

  const onFinish = vi.fn()
  const screen = await render(<FirstRunLauncher onFinish={onFinish} />)
  await page.getByRole('navigation').getByRole('button', { name: /能力与集成/ }).click()
  await page.getByText('Ego Lite', { exact: true }).click()
  await page.getByText('Playwright', { exact: true }).click()
  await page.getByRole('button', { name: '一键安装并进入 (2)' }).click()

  await vi.waitFor(() => expect(jobs.has('ego')).toBe(true))
  jobs.get('ego')!({ id: 'ego', group: 'extension', available: true, installable: true })
  await vi.waitFor(() => expect(jobs.has('playwright')).toBe(true))
  jobs.get('playwright')!({ id: 'playwright', group: 'extension', available: true, installable: true })

  await vi.waitFor(() => {
    expect((document.querySelector('#first-run-launcher') as HTMLElement).dataset.exitMode).toBe('explode')
    expect(document.querySelector('canvas[data-launcher-explosion="true"]')).not.toBeNull()
  }, { timeout: 800 })
  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce(), { timeout: 1500 })
  await screen.unmount()
})

it('dismisses quietly on Escape without explosion and restores focus', async () => {
  await page.viewport(1280, 820)
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(makeEnv(true))
  const onFinish = vi.fn()
  const opener = document.createElement('button')
  opener.id = 'test-wizard-opener'
  document.body.appendChild(opener)
  opener.focus()
  const screen = await render(<FirstRunLauncher openerId="test-wizard-opener" onFinish={onFinish} />)
  await userEvent.keyboard('{Escape}')
  expect((document.querySelector('#first-run-launcher') as HTMLElement).dataset.exitMode).toBe('dismiss')
  expect(document.querySelector('canvas[data-launcher-explosion="true"]')).toBeNull()
  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce(), { timeout: 1000 })
  await screen.unmount()
  expect(document.activeElement).toBe(opener)
  opener.remove()
})

it('skips explosion and confetti under prefers-reduced-motion', async () => {
  await page.viewport(1280, 820)
  vi.spyOn(Automation, 'launcherEnvironment').mockResolvedValue(makeEnv(true))
  const origMatch = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
    ...origMatch.call(window, query),
    matches: query.includes('prefers-reduced-motion'),
  }))
  const onFinish = vi.fn()
  const screen = await render(<FirstRunLauncher onFinish={onFinish} />)
  await page.getByRole('button', { name: '暂不配置，先浏览工作台' }).click()
  expect(document.querySelector('canvas[data-launcher-explosion="true"]')).toBeNull()
  expect((document.querySelector('#first-run-launcher') as HTMLElement).dataset.exitMode).toBe('dismiss')
  await vi.waitFor(() => expect(onFinish).toHaveBeenCalledOnce(), { timeout: 1000 })
  await screen.unmount()
})
