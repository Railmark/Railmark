'use client'

import { t } from './i18n'
import { useSyncExternalStore } from 'react'
import {
  ACCENTS, ACCENT_KEY, CUSTOM_ACCENT_KEY, DEFAULT_CUSTOM_ACCENT, HEX_COLOR, LAYOUT_KEY, SIDEBAR_LAYOUTS,
  type AccentId, type SidebarLayout,
} from './appearance-catalog'

// Separate keys keep a layout choice from overwriting a color picked in another window.
const optionsChanged = 'railmark:appearance-options'

function subscribe(listener: () => void) {
  function onStorage({ key }: StorageEvent) {
    if (key === null || key === LAYOUT_KEY || key === ACCENT_KEY || key === CUSTOM_ACCENT_KEY) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(optionsChanged, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(optionsChanged, listener)
  }
}

function read(key: string) {
  try { return window.localStorage.getItem(key) } catch { return null }
}

export function readSidebarLayout(): SidebarLayout {
  const value = read(LAYOUT_KEY)
  return SIDEBAR_LAYOUTS.find(layout => layout.id === value)?.id ?? 'atrium'
}

export function readAccent(): AccentId {
  const value = read(ACCENT_KEY)
  if (value === 'custom') return value
  return ACCENTS.find(color => color.id === value)?.id ?? 'default'
}

function readCustomAccent() {
  const value = read(CUSTOM_ACCENT_KEY)
  return value && HEX_COLOR.test(value) ? value.toUpperCase() : DEFAULT_CUSTOM_ACCENT
}

export function useCustomAccent() {
  return useSyncExternalStore(subscribe, readCustomAccent, () => DEFAULT_CUSTOM_ACCENT)
}

export function useSidebarLayout(): SidebarLayout {
  return useSyncExternalStore(subscribe, readSidebarLayout, () => 'atrium' as const)
}

export function useAccent(): AccentId {
  return useSyncExternalStore(subscribe, readAccent, () => 'default' as const)
}

export function saveAppearanceOption(...[key, value]:
  [typeof LAYOUT_KEY, SidebarLayout] | [typeof ACCENT_KEY, AccentId] | [typeof CUSTOM_ACCENT_KEY, string]) {
  if (key === CUSTOM_ACCENT_KEY && !HEX_COLOR.test(value)) throw new Error(t('请输入六位 HEX 颜色'))
  window.localStorage.setItem(key, value)
  window.dispatchEvent(new Event(optionsChanged))
}
