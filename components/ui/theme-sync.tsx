'use client'

import { useLocale } from '@/lib/i18n/use-locale'
import { I18nProvider } from '@heroui/react/rac'
import type { ReactNode } from 'react'
import { useEffect, useLayoutEffect } from 'react'
import { APP_ICON_KEY } from '@/lib/appearance-catalog'
import { normalizeAppIconMode, saveAppearanceOption, useAccent, useCustomAccent, useResolvedAppIcon } from '@/lib/appearance-options'
import { isDesktopRuntime } from '@/lib/cloud/runtime'
import { Desk } from '@/lib/mygo'
import {
  APPEARANCE_STORAGE_KEY,
  THEME_COLLECTION_STORAGE_KEY,
  applyThemeToDocument,
  normalizeAppearanceMode,
  readStoredThemePair,
  readThemePreference,
  saveThemePreference,
} from '@/lib/themes'

// Native macOS appearance changes update prefers-color-scheme in WKWebView;
// Desktop startup also pulls Desk.appearance() so saved appearance mode stays in sync without a topbar picker.
export function ThemeSync({ children }: { children?: ReactNode }) {
  const locale = useLocale()
  const accent = useAccent()
  const custom = useCustomAccent()
  const resolvedIcon = useResolvedAppIcon()
  useLayoutEffect(() => {
    const root = document.documentElement
    if (accent === 'custom') root.style.setProperty('--custom-accent', custom)
    else root.style.removeProperty('--custom-accent')
    if (accent === 'default') delete root.dataset.accent
    else root.dataset.accent = accent
  }, [accent, custom])

  useLayoutEffect(() => {
    document.documentElement.dataset.appIcon = resolvedIcon
    const href = resolvedIcon === 'light' ? '/icon-light.svg' : '/icon-dark.svg'
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"][data-rm-app-icon]')
      ?? document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'icon'
      document.head.appendChild(link)
    }
    link.dataset.rmAppIcon = 'true'
    link.type = 'image/svg+xml'
    if (link.getAttribute('href') !== href) link.setAttribute('href', href)
  }, [resolvedIcon])

  useEffect(() => {
    // WKWebView can suspend its animation clock before the first paint of a hidden window.
    const native = isDesktopRuntime()
    const syncVisibility = () => {
      document.documentElement.toggleAttribute('data-native-hidden', document.visibilityState === 'hidden')
    }
    if (native) {
      syncVisibility()
      document.addEventListener('visibilitychange', syncVisibility)
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    let ignore = false
    const sync = () => {
      if (isDesktopRuntime()) {
        const pair = readStoredThemePair()
        applyThemeToDocument({
          mode: media.matches ? 'dark' : 'light',
          ...pair,
        }, media.matches)
        return
      }
      applyThemeToDocument(readThemePreference(), media.matches)
    }
    const handleStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === APPEARANCE_STORAGE_KEY || event.key === THEME_COLLECTION_STORAGE_KEY) {
        sync()
      }
    }
    sync()
    if (isDesktopRuntime()) {
      void Desk.appearance().then(value => {
        if (ignore) return
        const next = {
          mode: normalizeAppearanceMode(value),
          ...readStoredThemePair(),
        }
        saveThemePreference(next)
        applyThemeToDocument(next, media.matches)
      }).catch(() => {})
      void Desk.appIcon().then(value => {
        if (!ignore) saveAppearanceOption(APP_ICON_KEY, normalizeAppIconMode(value))
      }).catch(() => {})
    }
    media.addEventListener('change', sync)
    window.addEventListener('storage', handleStorage)
    return () => {
      ignore = true
      if (native) {
        document.removeEventListener('visibilitychange', syncVisibility)
        document.documentElement.removeAttribute('data-native-hidden')
      }
      media.removeEventListener('change', sync)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])
  return <I18nProvider locale={locale}>{children}</I18nProvider>
}
