import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'

export type SettingsSection = 'appearance' | 'ai' | 'browser' | 'collab' | 'capabilities'

export const settingsRoute = '#/settings'
export const appearanceSettingsRoute = '#/settings/appearance'
export const settingsTriggerId = 'open-workspace-settings'
export const settingsHeadingId = 'workspace-settings-heading'

export const aiSettingsRoute = '#/settings/ai'
export const aiSettingsTriggerId = 'open-ai-settings'
export const aiSettingsHeadingId = 'ai-settings-heading'
export const capabilitySettingsRoute = '#/settings/capabilities'
export const browserSettingsRoute = '#/settings/browser'
export const browserSettingsTriggerId = 'open-browser-settings'
export const browserSettingsHeadingId = 'browser-settings-heading'

const SECTION_ROUTES: Record<SettingsSection, string> = {
  collab: '#/settings/collab',
  appearance: settingsRoute,
  ai: aiSettingsRoute,
  capabilities: capabilitySettingsRoute,
  browser: browserSettingsRoute,
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  window.addEventListener('popstate', onChange)
  return () => {
    window.removeEventListener('hashchange', onChange)
    window.removeEventListener('popstate', onChange)
  }
}

function resolveSectionFromHash(hash: string): SettingsSection | null {
  if (hash === SECTION_ROUTES.collab) return 'collab'
  if (hash === settingsRoute || hash === appearanceSettingsRoute) return 'appearance'
  if (hash === aiSettingsRoute) return 'ai'
  if (hash === capabilitySettingsRoute) return 'capabilities'
  if (hash === browserSettingsRoute) return 'browser'
  return null
}

function getHashSnapshot(): string {
  return window.location.hash
}

function getServerSnapshot(): string {
  return ''
}

function hasBlockingLayer(): boolean {
  // The workspace stays mounted behind settings, including its inline listboxes.
  return Array.from(document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
  )).some(layer => !layer.closest('[inert], [data-slot="sidebar-content"]') && layer.getClientRects().length > 0)
}

function isEditableElement(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'),
  )
}

export function useWorkspaceSettingsRoute() {
  const hash = useSyncExternalStore(subscribe, getHashSnapshot, getServerSnapshot)
  const activeSection = resolveSectionFromHash(hash)
  const open = activeSection !== null
  const section: SettingsSection = activeSection ?? 'appearance'
  const wasOpen = useRef(false)
  const restoreFocus = useRef(true)

  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      document.getElementById(settingsHeadingId)?.focus({ preventScroll: true })
    } else if (!open && wasOpen.current && restoreFocus.current) {
      document.getElementById(settingsTriggerId)?.focus({ preventScroll: true })
    }
    wasOpen.current = open
    restoreFocus.current = true
  }, [open])

  const openSection = useCallback((target: SettingsSection = 'appearance') => {
    const nextHash = SECTION_ROUTES[target]
    if (window.location.hash === nextHash) return
    const alreadyInSettings = resolveSectionFromHash(window.location.hash) !== null
    if (alreadyInSettings) {
      window.history.replaceState(window.history.state, '', nextHash)
    } else {
      window.history.pushState({ fromRailmarkWorkspace: true }, '', nextHash)
    }
    window.dispatchEvent(new Event('hashchange'))
  }, [])

  const close = useCallback((focus = true) => {
    if (resolveSectionFromHash(window.location.hash) === null) return
    restoreFocus.current = focus
    if (window.history.state?.fromRailmarkWorkspace) {
      window.history.back()
    } else {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      window.dispatchEvent(new Event('hashchange'))
    }
  }, [])

  const toggle = useCallback(() => {
    if (resolveSectionFromHash(window.location.hash) !== null) close(true)
    else openSection('appearance')
  }, [close, openSection])

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (hasBlockingLayer() || isEditableElement(event.target)) return
      event.preventDefault()
      close(true)
    }
    // React Aria buttons may consume Escape before it bubbles back to the window.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, close])

  return { open, section, openSection, close, toggle }
}

export function useAISettingsRoute() {
  const route = useWorkspaceSettingsRoute()
  return { open: route.open && route.section === 'ai', show: () => route.openSection('ai'), close: route.close }
}

export function useBrowserSettingsRoute() {
  const route = useWorkspaceSettingsRoute()
  return { open: route.open && route.section === 'browser', show: () => route.openSection('browser'), close: route.close }
}
