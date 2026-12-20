'use client'

import { t } from '../../lib/i18n'
import { useEffect } from 'react'
import { create } from 'zustand'
import { isDesktopRuntime } from '../../lib/cloud/runtime'
import { Automation } from '../../lib/mygo-automation'
import type { BotRunnerInfo, Capabilities, DirectProviderInput, DirectProviderStatus } from '../../lib/mygo-automation'
import { readableError } from '../../lib/utils'

export const PROVIDERS = { codex: 'Codex', claude: 'Claude Code' } as const
export type ProviderId = keyof typeof PROVIDERS
export const providerIds = Object.keys(PROVIDERS) as ProviderId[]

const WEB_DIRECT_PREVIEW: DirectProviderStatus[] = [
  { id: 'openai', label: 'OpenAI', protocol: 'openai', configured: false, fromEnv: false, keyHint: '', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4', isDefault: false },
  { id: 'anthropic', label: 'Anthropic Claude', protocol: 'anthropic', configured: false, fromEnv: false, keyHint: '', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-6', isDefault: false },
  { id: 'grok', label: 'xAI Grok', protocol: 'openai', configured: false, fromEnv: false, keyHint: '', baseUrl: 'https://api.x.ai/v1', model: 'grok-4', isDefault: false },
  { id: 'gemini', label: 'Google Gemini', protocol: 'gemini', configured: false, fromEnv: false, keyHint: '', baseUrl: 'https://generativelanguage.googleapis.com', model: 'gemini-2.5-pro', isDefault: false },
  { id: 'custom', label: t('自定义 OpenAI 兼容网关'), protocol: 'openai', configured: false, fromEnv: false, keyHint: '', baseUrl: '', model: 'deepseek-chat', isDefault: false },
]

const WEB_RUNNERS_PREVIEW: BotRunnerInfo[] = [
  { id: 'codex', available: false, binaryPath: '', detectedModel: '', customGateway: false, gatewayHost: '', canAssist: false },
  { id: 'claude', available: false, binaryPath: '', detectedModel: '', customGateway: false, gatewayHost: '', canAssist: false },
  { id: 'gemini', available: false, binaryPath: '', detectedModel: '', customGateway: false, gatewayHost: '', canAssist: false },
  { id: 'antigravity', available: false, binaryPath: '', detectedModel: '', customGateway: false, gatewayHost: '', canAssist: false },
]

interface AutomationSettings {
  provider?: ProviderId
  capabilities?: Capabilities
  directProviders: DirectProviderStatus[]
  runners: BotRunnerInfo[]
  detecting: boolean
  loading: boolean
  loadingDirect: boolean
  saving?: ProviderId
  detectionError: string
  preferenceError: string
  saveError: string
  directError: string
  detect: () => Promise<void>
  load: () => Promise<void>
  loadDirect: () => Promise<void>
  detectRunners: () => Promise<void>
  saveDirect: (input: DirectProviderInput) => Promise<boolean>
  setProvider: (provider: ProviderId) => Promise<boolean>
}

const useAutomationSettings = create<AutomationSettings>((set, get) => ({
  directProviders: WEB_DIRECT_PREVIEW,
  runners: WEB_RUNNERS_PREVIEW,
  detecting: false,
  loading: false,
  loadingDirect: false,
  detectionError: '',
  preferenceError: '',
  saveError: '',
  directError: '',
  async detect() {
    if (!isDesktopRuntime() || get().detecting) return
    set({ detecting: true, detectionError: '' })
    try {
      set({ capabilities: await Automation.capabilities() })
    } catch (error) {
      set({ capabilities: undefined, detectionError: readableError(error) })
    } finally {
      set({ detecting: false })
    }
  },
  async loadDirect() {
    if (!isDesktopRuntime()) {
      set({ directProviders: WEB_DIRECT_PREVIEW })
      return
    }
    set({ loadingDirect: true, directError: '' })
    try {
      set({ directProviders: await Automation.directProviders() })
    } catch (error) {
      set({ directError: readableError(error) })
    } finally {
      set({ loadingDirect: false })
    }
  },
  async detectRunners() {
    if (!isDesktopRuntime()) {
      set({ runners: WEB_RUNNERS_PREVIEW })
      return
    }
    try {
      set({ runners: await Automation.detectBotRunners() })
    } catch {
      set({ runners: [] })
    }
  },
  async saveDirect(input) {
    if (!isDesktopRuntime()) return false
    set({ directError: '' })
    try {
      const next = await Automation.saveDirectProvider(input)
      set({ directProviders: next })
      return true
    } catch (error) {
      set({ directError: readableError(error) })
      return false
    }
  },
  async load() {
    if (!isDesktopRuntime()) {
      set({ provider: 'codex' })
      return
    }
    if (get().provider || get().loading) return
    set({ loading: true, preferenceError: '' })
    try {
      const provider = await Automation.defaultProvider()
      set({ provider: provider === 'claude' ? 'claude' : 'codex' })
    } catch (error) {
      set({ preferenceError: readableError(error) })
    } finally {
      set({ loading: false })
    }
  },
  async setProvider(provider) {
    if (!get().provider || get().provider === provider || get().saving) return false
    set({ saving: provider, saveError: '' })
    try {
      await Automation.setDefaultProvider(provider)
      set({ provider })
      return true
    } catch (error) {
      set({ saveError: readableError(error) })
      return false
    } finally {
      set({ saving: undefined })
    }
  },
}))

// 应用启动时检测一次；之后各页面复用结果，需要时点「重新检测」。
export function detectAutomation(): Promise<void> {
  return useAutomationSettings.getState().detect()
}

export function useAutomationConfiguration() {
  const settings = useAutomationSettings()
  const { detect, load, loadDirect, detectRunners } = settings
  useEffect(() => {
    void load()
    void loadDirect()
    void detectRunners()
    if (!useAutomationSettings.getState().capabilities) void detect()
  }, [detect, load, loadDirect, detectRunners])

  const defaultDirect = settings.directProviders.find(item => item.configured && item.isDefault)
    ?? settings.directProviders.find(item => item.configured)

  return {
    ...settings,
    defaultDirect,
    available: !settings.detecting && !settings.saving
      && !!settings.capabilities?.providers.find(item => item.id === settings.provider)?.available,
    providerLabel: settings.provider && PROVIDERS[settings.provider],
  }
}
