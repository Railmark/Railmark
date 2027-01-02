import { beforeEach, describe, expect, it } from 'vitest'
import {
  ONBOARDING_DEMO_KEY,
  ONBOARDING_DEMO_STAGE_KEY,
  ONBOARDING_DISMISSED_KEY,
  normalizeDemoStage,
  resolveOnboardingMode,
  useColdStartStore,
} from '@/lib/onboarding/cold-start-store'
import { buildDemoMetrics, getDemoFixture } from '@/lib/onboarding/demo-fixture'

describe('cold-start onboarding store', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    const mockStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
      removeItem: (key: string) => { store.delete(key) },
      clear: () => { store.clear() },
    }
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: mockStorage },
      configurable: true,
    })
    useColdStartStore.getState().restore()
  })

  it('resolves onboarding, demo, and silent modes accurately', () => {
    expect(resolveOnboardingMode({ dismissed: false, demoActive: false }, 0)).toBe('onboarding')
    expect(resolveOnboardingMode({ dismissed: false, demoActive: true }, 0)).toBe('demo')
    expect(resolveOnboardingMode({ dismissed: true, demoActive: true }, 0)).toBe('demo')
    expect(resolveOnboardingMode({ dismissed: true, demoActive: false }, 0)).toBe('silent')
    expect(resolveOnboardingMode({ dismissed: false, demoActive: false }, 1)).toBe('silent')
    expect(resolveOnboardingMode({ dismissed: false, demoActive: true }, 2)).toBe('silent')
  })

  it('persists dismiss, restore, loadDemo, clearDemo, and setDemoStage to localStorage', () => {
    const store = useColdStartStore.getState()
    store.dismiss()
    expect(useColdStartStore.getState().dismissed).toBe(true)
    expect(window.localStorage.getItem(ONBOARDING_DISMISSED_KEY)).toBe('1')
    expect(window.localStorage.getItem(ONBOARDING_DEMO_KEY)).toBeNull()

    store.loadDemo()
    expect(useColdStartStore.getState().demoActive).toBe(true)
    expect(useColdStartStore.getState().dismissed).toBe(false)
    expect(useColdStartStore.getState().demoStage).toBe(1)
    expect(window.localStorage.getItem(ONBOARDING_DEMO_KEY)).toBe('1')
    expect(window.localStorage.getItem(ONBOARDING_DEMO_STAGE_KEY)).toBe('1')

    store.setDemoStage(2)
    expect(useColdStartStore.getState().demoStage).toBe(2)
    expect(window.localStorage.getItem(ONBOARDING_DEMO_STAGE_KEY)).toBe('2')

    store.clearDemo()
    expect(useColdStartStore.getState().demoActive).toBe(false)
    expect(useColdStartStore.getState().demoStage).toBe(1)
    expect(window.localStorage.getItem(ONBOARDING_DEMO_KEY)).toBeNull()

    store.dismiss()
    store.restore()
    expect(useColdStartStore.getState().dismissed).toBe(false)
    expect(useColdStartStore.getState().demoActive).toBe(false)
    expect(window.localStorage.getItem(ONBOARDING_DISMISSED_KEY)).toBeNull()
  })

  it('normalizes invalid demo stage values safely to 1', () => {
    expect(normalizeDemoStage('0')).toBe(0)
    expect(normalizeDemoStage(0)).toBe(0)
    expect(normalizeDemoStage('2')).toBe(2)
    expect(normalizeDemoStage(2)).toBe(2)
    expect(normalizeDemoStage('bad')).toBe(1)
    expect(normalizeDemoStage(null)).toBe(1)
    expect(normalizeDemoStage(99)).toBe(1)
  })
})

describe('demo-notes-app fixture', () => {
  it('reports honest metrics across collaboration stages', () => {
    expect(buildDemoMetrics(0)).toEqual({ completed: 0, total: 2, inProgress: 1, stageNumber: 1, stageTotal: 3 })
    expect(buildDemoMetrics(1)).toEqual({ completed: 0, total: 2, inProgress: 1, stageNumber: 2, stageTotal: 3 })
    expect(buildDemoMetrics(2)).toEqual({ completed: 1, total: 2, inProgress: 0, stageNumber: 3, stageTotal: 3 })
  })

  it('updates the first requirement state to done only at final stage', () => {
    const mid = getDemoFixture(1)
    expect(mid.repoName).toBe('demo-notes-app')
    expect(mid.requirements).toHaveLength(2)
    expect(mid.requirements[0].state).toBe('in_progress')
    expect(mid.requirements[1].state).toBe('todo')
    expect(mid.stages).toHaveLength(3)
    expect(mid.stages.every(stage => stage.diffs.length > 0)).toBe(true)

    const done = getDemoFixture(2)
    expect(done.requirements[0].state).toBe('done')
    expect(done.requirements[1].state).toBe('todo')
  })
})
