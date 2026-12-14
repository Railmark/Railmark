'use client'

import { I18nProvider } from '@heroui/react/rac'
import type { ReactNode } from 'react'
import { useEffect } from 'react'
import { isDesktopRuntime } from '../../lib/cloud/runtime'
import {
  APPEARANCE_STORAGE_KEY,
  THEME_COLLECTION_STORAGE_KEY,
  applyThemeToDocument,
  readStoredThemePair,
  readThemePreference,
} from '../../lib/themes'

// Native macOS appearance changes update prefers-color-scheme in WKWebView;
// Web runtime derives both polarity (data-theme) and active collection theme (data-palette) from local preference.
export function ThemeSync({ children }: { children?: ReactNode }) {
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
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
    media.addEventListener('change', sync)
    window.addEventListener('storage', handleStorage)
    return () => {
      media.removeEventListener('change', sync)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])
  return <I18nProvider locale="zh-CN">{children}</I18nProvider>
}
