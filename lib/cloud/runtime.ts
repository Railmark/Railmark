'use client'

import { t } from '../i18n'
import { isMyGo } from 'mygo-runtime'
import { useSyncExternalStore } from 'react'
import { Desk } from '../mygo'
import {
  applyThemeToDocument,
  normalizeAppearanceMode,
  readThemePreference,
  saveThemePreference,
} from '../themes'

const subscribeNoop = () => () => {}

export function isDesktopRuntime(): boolean {
  return isMyGo()
}

export function useIsDesktopRuntime(): boolean {
  return useSyncExternalStore(subscribeNoop, isDesktopRuntime, () => false)
}

export async function copyToClipboard(value: string): Promise<void> {
  if (isDesktopRuntime()) {
    await Desk.copyText(value)
    return
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }
  throw new Error(t('当前环境不支持剪贴板写入'))
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isDesktopRuntime()) {
    await Desk.openLink(url)
    return
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function readWebAppearance(): string {
  return readThemePreference().mode
}

export function applyWebAppearance(mode: string): void {
  const current = readThemePreference()
  const next = {
    ...current,
    mode: normalizeAppearanceMode(mode),
  }
  saveThemePreference(next)
  applyThemeToDocument(next)
}
