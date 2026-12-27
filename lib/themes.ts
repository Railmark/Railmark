import { t } from './i18n'
export type ThemePolarity = 'light' | 'dark'
export type AppearanceMode = 'system' | ThemePolarity
export type ThemeId =
  | 'github-light'
  | 'daylight-light'
  | 'mist-light'
  | 'paper-light'
  | 'celadon-light'
  | 'linear-dark'
  | 'obsidian-dark'
  | 'mist-dark'
  | 'ink-dark'
  | 'fjord-dark'

export interface ThemeSwatches {
  canvas: string
  surface: string
  accent: string
}

export interface ThemeDefinition {
  id: ThemeId
  name: string
  shortName: string
  polarity: ThemePolarity
  description: string
  swatches: ThemeSwatches
}

export interface ThemePreference {
  mode: AppearanceMode
  lightThemeId: ThemeId
  darkThemeId: ThemeId
}

export const APPEARANCE_STORAGE_KEY = 'railmark.appearance.v1'
export const THEME_COLLECTION_STORAGE_KEY = 'railmark.theme-collection.v1'
export const THEME_CHANGE_EVENT = 'railmark:theme-change'

export const DEFAULT_LIGHT_THEME_ID: ThemeId = 'github-light'
export const DEFAULT_DARK_THEME_ID: ThemeId = 'linear-dark'

export const THEME_COLLECTION: readonly ThemeDefinition[] = [
  {
    id: 'github-light',
    get name() { return t('GitHub 亮色') },
    get shortName() { return t('亮色') },
    polarity: 'light',
    get description() { return t('标准 GitHub Primer 亮色阶梯、冷灰发丝边框与高对比蓝主色') },
    swatches: {
      canvas: '#f8fafc',
      surface: '#ffffff',
      accent: '#0969da',
    },
  },
  {
    id: 'daylight-light',
    get name() { return t('极昼纯白') },
    get shortName() { return t('极昼') },
    polarity: 'light',
    get description() { return t('零蓝偏纯中性锌白阶梯、高对比深墨文字与纯净极简主色') },
    swatches: { canvas: '#f9f9fb', surface: '#ffffff', accent: '#18181b' },
  },
  {
    id: 'mist-light',
    get name() { return t('雾白亮色') },
    get shortName() { return t('雾白') },
    polarity: 'light',
    get description() { return t('柔和的灰白背景、墨灰文字与低饱和靛蓝') },
    swatches: {
      canvas: '#f5f6f8',
      surface: '#ffffff',
      accent: '#555e93',
    },
  },
  {
    id: 'paper-light',
    get name() { return t('纸白亮色') },
    get shortName() { return t('纸白') },
    polarity: 'light',
    get description() { return t('暖白纸面、深墨文字与松石色重点') },
    swatches: { canvas: '#f5f3ee', surface: '#fcfbf8', accent: '#165d58' },
  },
  {
    id: 'celadon-light',
    get name() { return t('青瓷亮色') },
    get shortName() { return t('青瓷') },
    polarity: 'light',
    get description() { return t('微绿竹青护眼纸面、松烟文字与森林青主色') },
    swatches: { canvas: '#f4f8f6', surface: '#fcfefd', accent: '#28644b' },
  },
  {
    id: 'linear-dark',
    get name() { return t('Linear 暗色') },
    get shortName() { return t('暗色') },
    polarity: 'dark',
    get description() { return t('深炭石墨五层阶梯、低眩光柔白文字与 Linear 亮靛紫主色') },
    swatches: {
      canvas: '#18191d',
      surface: '#1f2125',
      accent: '#5768d6',
    },
  },
  {
    id: 'obsidian-dark',
    get name() { return t('曜石深黑') },
    get shortName() { return t('曜石') },
    polarity: 'dark',
    get description() { return t('OLED 深邃真黑阶梯、微光发丝边框与高对比银白主色') },
    swatches: { canvas: '#0d0f13', surface: '#181b22', accent: '#e4e7ec' },
  },
  {
    id: 'mist-dark',
    get name() { return t('雾黑暗色') },
    get shortName() { return t('雾黑') },
    polarity: 'dark',
    get description() { return t('雾灰黑背景、柔白文字与浅靛蓝高亮') },
    swatches: {
      canvas: '#191c22',
      surface: '#21252d',
      accent: '#aab8ef',
    },
  },
  {
    id: 'ink-dark',
    get name() { return t('墨黑暗色') },
    get shortName() { return t('墨黑') },
    polarity: 'dark',
    get description() { return t('暖炭黑底、柔白文字与浅松石色重点') },
    swatches: { canvas: '#1e1d1b', surface: '#272624', accent: '#83d4be' },
  },
  {
    id: 'fjord-dark',
    get name() { return t('峡湾极夜') },
    get shortName() { return t('峡湾') },
    polarity: 'dark',
    get description() { return t('北欧深海冷青石板蓝阶梯、柔白文字与冰青主色') },
    swatches: { canvas: '#141a25', surface: '#20293a', accent: '#6fcbdc' },
  },
] as const

export function normalizeAppearanceMode(value?: string | null): AppearanceMode {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function getThemeById(id?: string | null): ThemeDefinition | undefined {
  if (!id) return undefined
  return THEME_COLLECTION.find(theme => theme.id === id)
}

export function getThemesByPolarity(polarity: ThemePolarity): ThemeDefinition[] {
  return THEME_COLLECTION.filter(theme => theme.polarity === polarity)
}

export function resolveThemeId(id: string | null | undefined, polarity: ThemePolarity): ThemeId {
  const matched = getThemeById(id)
  if (matched && matched.polarity === polarity) {
    return matched.id
  }
  return polarity === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID
}

export function resolveActiveTheme(pref: ThemePreference, systemPrefersDark: boolean): ThemeDefinition {
  const polarity: ThemePolarity =
    pref.mode === 'dark' || (pref.mode === 'system' && systemPrefersDark) ? 'dark' : 'light'
  const themeId = resolveThemeId(
    polarity === 'dark' ? pref.darkThemeId : pref.lightThemeId,
    polarity,
  )
  return getThemeById(themeId)!
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function readStoredThemePair(): { lightThemeId: ThemeId; darkThemeId: ThemeId } {
  const fallback = {
    lightThemeId: DEFAULT_LIGHT_THEME_ID,
    darkThemeId: DEFAULT_DARK_THEME_ID,
  }
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(THEME_COLLECTION_STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { lightThemeId?: unknown; darkThemeId?: unknown }
    return {
      lightThemeId: resolveThemeId(typeof parsed.lightThemeId === 'string' ? parsed.lightThemeId : null, 'light'),
      darkThemeId: resolveThemeId(typeof parsed.darkThemeId === 'string' ? parsed.darkThemeId : null, 'dark'),
    }
  } catch {
    return fallback
  }
}

export function readThemePreference(): ThemePreference {
  const pair = readStoredThemePair()
  if (typeof window === 'undefined') {
    return { mode: 'system', ...pair }
  }
  try {
    const savedMode = window.localStorage.getItem(APPEARANCE_STORAGE_KEY)
    return {
      mode: normalizeAppearanceMode(savedMode),
      ...pair,
    }
  } catch {
    return { mode: 'system', ...pair }
  }
}

export function saveThemePreference(pref: ThemePreference): void {
  if (typeof window === 'undefined') return
  const normalized: ThemePreference = {
    mode: normalizeAppearanceMode(pref.mode),
    lightThemeId: resolveThemeId(pref.lightThemeId, 'light'),
    darkThemeId: resolveThemeId(pref.darkThemeId, 'dark'),
  }
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, normalized.mode)
    window.localStorage.setItem(
      THEME_COLLECTION_STORAGE_KEY,
      JSON.stringify({
        lightThemeId: normalized.lightThemeId,
        darkThemeId: normalized.darkThemeId,
      }),
    )
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

let themeFlushEl: HTMLStyleElement | null = null
let themeFlushRaf = 0

function beginThemeFlush(): boolean {
  if (typeof document.createElement !== 'function' || !document.head?.appendChild) return false
  if (themeFlushRaf && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
    window.cancelAnimationFrame(themeFlushRaf)
    themeFlushRaf = 0
  }
  themeFlushEl?.remove()
  const style = document.createElement('style')
  style.dataset.rmThemeFlush = ''
  style.textContent = '*, *::before, *::after { transition: none !important; transition-duration: 0s !important; }'
  document.head.appendChild(style)
  themeFlushEl = style
  return true
}

function endThemeFlush(): void {
  const el = themeFlushEl
  if (!el) return
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    themeFlushRaf = window.requestAnimationFrame(() => {
      themeFlushRaf = window.requestAnimationFrame(() => {
        themeFlushRaf = 0
        if (themeFlushEl === el) themeFlushEl = null
        el.remove()
      })
    })
  } else {
    themeFlushEl = null
    el.remove()
  }
}

export function applyThemeToDocument(
  pref: ThemePreference,
  systemPrefersDark: boolean = getSystemPrefersDark(),
): ThemeDefinition {
  const active = resolveActiveTheme(pref, systemPrefersDark)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    const isDark = active.polarity === 'dark'
    const changed = root.dataset.palette !== active.id || root.dataset.theme !== active.polarity
    const flushing = changed ? beginThemeFlush() : false
    root.dataset.theme = active.polarity
    root.dataset.palette = active.id
    root.classList.toggle('dark', isDark)
    root.classList.toggle('light', !isDark)
    if (root.style) root.style.colorScheme = active.polarity
    if (flushing) {
      // Force synchronous style recalc while transitions are suppressed so WebKit/WKWebView
      // resolves every var(--foreground)/var(--wb-*) immediately without stalling mid-transition.
      void root.offsetHeight
      endThemeFlush()
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: active }))
  }
  return active
}
