'use client'

import { isMyGo } from 'mygo-runtime'
import { useSyncExternalStore } from 'react'
import { Desk } from '../mygo'

const APPEARANCE_KEY = 'railmark.appearance.v1'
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
  throw new Error('当前环境不支持剪贴板写入')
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
  if (typeof window === 'undefined') return 'system'
  const saved = window.localStorage.getItem(APPEARANCE_KEY)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

export function applyWebAppearance(mode: string): void {
  const normalized = mode === 'light' || mode === 'dark' ? mode : 'system'
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(APPEARANCE_KEY, normalized)
  }
  if (typeof document === 'undefined') return
  const prefersDark = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches
  const isDark = normalized === 'dark' || (normalized === 'system' && prefersDark)
  document.documentElement.classList.toggle('dark', isDark)
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light')
}
