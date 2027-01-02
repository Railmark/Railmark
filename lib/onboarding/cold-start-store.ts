'use client'

import { create } from 'zustand'

export const ONBOARDING_DISMISSED_KEY = 'railmark.onboarding.dismissed.v1'
export const ONBOARDING_DEMO_KEY = 'railmark.onboarding.demo.v1'
export const ONBOARDING_DEMO_STAGE_KEY = 'railmark.onboarding.demo-stage.v1'

export type DemoStage = 0 | 1 | 2
export type OnboardingMode = 'demo' | 'onboarding' | 'silent'

interface PersistedOnboarding {
  dismissed: boolean
  demoActive: boolean
  demoStage: DemoStage
}

export interface ColdStartState extends PersistedOnboarding {
  dismiss: () => void
  restore: () => void
  loadDemo: () => void
  clearDemo: () => void
  setDemoStage: (stage: DemoStage) => void
  syncFromStorage: () => void
}

function readStorage(key: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch {
    // Storage errors must not block in-memory onboarding state.
  }
}

export function normalizeDemoStage(raw: unknown): DemoStage {
  if (raw === 0 || raw === '0') return 0
  if (raw === 2 || raw === '2') return 2
  return 1
}

export function readPersistedOnboarding(): PersistedOnboarding {
  const dismissed = readStorage(ONBOARDING_DISMISSED_KEY) === '1'
  const demoActive = readStorage(ONBOARDING_DEMO_KEY) === '1'
  const demoStage = normalizeDemoStage(readStorage(ONBOARDING_DEMO_STAGE_KEY))
  return { dismissed, demoActive, demoStage }
}

export function resolveOnboardingMode(
  state: Pick<PersistedOnboarding, 'dismissed' | 'demoActive'>,
  realVersionCount: number,
): OnboardingMode {
  if (realVersionCount > 0) return 'silent'
  if (state.demoActive) return 'demo'
  if (!state.dismissed) return 'onboarding'
  return 'silent'
}

export const useColdStartStore = create<ColdStartState>((set) => ({
  ...readPersistedOnboarding(),

  dismiss() {
    writeStorage(ONBOARDING_DISMISSED_KEY, '1')
    writeStorage(ONBOARDING_DEMO_KEY, null)
    set({ dismissed: true, demoActive: false })
  },

  restore() {
    writeStorage(ONBOARDING_DISMISSED_KEY, null)
    writeStorage(ONBOARDING_DEMO_KEY, null)
    writeStorage(ONBOARDING_DEMO_STAGE_KEY, '1')
    set({ dismissed: false, demoActive: false, demoStage: 1 })
  },

  loadDemo() {
    writeStorage(ONBOARDING_DISMISSED_KEY, null)
    writeStorage(ONBOARDING_DEMO_KEY, '1')
    writeStorage(ONBOARDING_DEMO_STAGE_KEY, '1')
    set({ dismissed: false, demoActive: true, demoStage: 1 })
  },

  clearDemo() {
    writeStorage(ONBOARDING_DEMO_KEY, null)
    writeStorage(ONBOARDING_DEMO_STAGE_KEY, '1')
    set({ demoActive: false, demoStage: 1 })
  },

  setDemoStage(stage) {
    const next = normalizeDemoStage(stage)
    writeStorage(ONBOARDING_DEMO_STAGE_KEY, String(next))
    set({ demoStage: next })
  },

  syncFromStorage() {
    set(readPersistedOnboarding())
  },
}))
