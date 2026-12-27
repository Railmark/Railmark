import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  THEME_COLLECTION,
  THEME_COLLECTION_STORAGE_KEY,
  applyThemeToDocument,
  readThemePreference,
  resolveActiveTheme,
  saveThemePreference,
} from '@/lib/themes'

function installDom(prefersDark: boolean): {
  storage: Map<string, string>
  classes: Set<string>
  dataset: Record<string, string>
  dispatched: string[]
} {
  const storage = new Map<string, string>()
  const classes = new Set<string>()
  const dataset: Record<string, string> = {}
  const dispatched: string[] = []

  const localStorage: Storage = {
    get length() { return storage.size },
    clear() { storage.clear() },
    getItem(key: string) { return storage.get(key) ?? null },
    key(index: number) { return [...storage.keys()][index] ?? null },
    removeItem(key: string) { storage.delete(key) },
    setItem(key: string, value: string) { storage.set(key, String(value)) },
  }

  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage,
      matchMedia: vi.fn().mockReturnValue({ matches: prefersDark }),
      dispatchEvent: (event: Event) => {
        dispatched.push(event.type)
        return true
      },
    },
    configurable: true,
    writable: true,
  })

  Object.defineProperty(globalThis, 'document', {
    value: {
      documentElement: {
        dataset,
        classList: {
          toggle(name: string, force?: boolean) {
            if (force === undefined) {
              if (classes.has(name)) {
                classes.delete(name)
                return false
              }
              classes.add(name)
              return true
            }
            if (force) classes.add(name)
            else classes.delete(name)
            return force
          },
        },
      },
    },
    configurable: true,
    writable: true,
  })

  return { storage, classes, dataset, dispatched }
}

describe('Base theme collection & preference resolution', () => {
  let dom: ReturnType<typeof installDom>

  beforeEach(() => {
    dom = installDom(false)
  })

  it('registers the 5 light and 5 dark palette pairs', () => {
    expect(THEME_COLLECTION.map(theme => theme.id)).toEqual([
      'github-light', 'daylight-light', 'mist-light', 'paper-light', 'celadon-light',
      'linear-dark', 'obsidian-dark', 'mist-dark', 'ink-dark', 'fjord-dark',
    ])
    expect(THEME_COLLECTION.every(theme => Boolean(theme.swatches.canvas && theme.swatches.accent))).toBe(true)
  })

  it('remembers the new daylight/obsidian and celadon/fjord pairs in system mode', () => {
    saveThemePreference({ mode: 'system', lightThemeId: 'daylight-light', darkThemeId: 'obsidian-dark' })
    expect(resolveActiveTheme(readThemePreference(), false).id).toBe('daylight-light')
    expect(resolveActiveTheme(readThemePreference(), true).id).toBe('obsidian-dark')
    saveThemePreference({ mode: 'system', lightThemeId: 'celadon-light', darkThemeId: 'fjord-dark' })
    expect(resolveActiveTheme(readThemePreference(), false).id).toBe('celadon-light')
    expect(resolveActiveTheme(readThemePreference(), true).id).toBe('fjord-dark')
  })

  it('remembers the paper and ink pair independently in system mode', () => {
    saveThemePreference({ mode: 'system', lightThemeId: 'paper-light', darkThemeId: 'ink-dark' })
    expect(resolveActiveTheme(readThemePreference(), false).id).toBe('paper-light')
    expect(resolveActiveTheme(readThemePreference(), true).id).toBe('ink-dark')
  })

  it('resolves active theme across system, explicit polarity, and legacy/unknown fallback IDs', () => {
    const base = {
      mode: 'system' as const,
      lightThemeId: DEFAULT_LIGHT_THEME_ID,
      darkThemeId: DEFAULT_DARK_THEME_ID,
    }
    expect(resolveActiveTheme(base, false).id).toBe('github-light')
    expect(resolveActiveTheme(base, true).id).toBe('linear-dark')
    expect(resolveActiveTheme({ ...base, mode: 'dark' }, false).id).toBe('linear-dark')
    expect(resolveActiveTheme({ ...base, mode: 'light' }, true).id).toBe('github-light')

    const legacy = {
      mode: 'light' as const,
      lightThemeId: 'linear-light' as typeof DEFAULT_LIGHT_THEME_ID,
      darkThemeId: 'removed-legacy-dark' as typeof DEFAULT_DARK_THEME_ID,
    }
    expect(resolveActiveTheme(legacy, false).id).toBe('github-light')
  })

  it('keeps both mist palettes when system mode switches between light and dark', () => {
    saveThemePreference({ mode: 'system', lightThemeId: 'mist-light', darkThemeId: 'mist-dark' })
    const pref = readThemePreference()
    expect(resolveActiveTheme(pref, false).id).toBe('mist-light')
    expect(resolveActiveTheme(pref, true).id).toBe('mist-dark')
    expect(applyThemeToDocument(pref, true).id).toBe('mist-dark')
    expect(dom.dataset.theme).toBe('dark')
    expect(applyThemeToDocument(pref, false).id).toBe('mist-light')
    expect(dom.dataset.palette).toBe('mist-light')
  })

  it('applies data-theme, data-palette, and root polarity classes consistently', () => {
    const appliedDark = applyThemeToDocument({
      mode: 'dark',
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    }, false)
    expect(appliedDark.id).toBe('linear-dark')
    expect(dom.dataset.theme).toBe('dark')
    expect(dom.dataset.palette).toBe('linear-dark')
    expect(dom.classes.has('dark')).toBe(true)
    expect(dom.classes.has('light')).toBe(false)

    const appliedLight = applyThemeToDocument({
      mode: 'light',
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    }, true)
    expect(appliedLight.id).toBe('github-light')
    expect(dom.dataset.theme).toBe('light')
    expect(dom.dataset.palette).toBe('github-light')
    expect(dom.classes.has('light')).toBe(true)
    expect(dom.classes.has('dark')).toBe(false)
  })

  it('persists and restores preferences while staying compatible with legacy appearance key', () => {
    dom.storage.set(APPEARANCE_STORAGE_KEY, 'dark')
    expect(readThemePreference()).toEqual({
      mode: 'dark',
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    })

    saveThemePreference({
      mode: 'light',
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    })
    expect(dom.storage.get(APPEARANCE_STORAGE_KEY)).toBe('light')
    expect(JSON.parse(dom.storage.get(THEME_COLLECTION_STORAGE_KEY) ?? '{}')).toEqual({
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    })
    expect(readThemePreference()).toEqual({
      mode: 'light',
      lightThemeId: 'github-light',
      darkThemeId: 'linear-dark',
    })
  })
})
