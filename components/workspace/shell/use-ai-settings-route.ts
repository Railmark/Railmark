import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'

export const aiSettingsRoute = '#/settings/ai'
export const aiSettingsTriggerId = 'open-ai-settings'
export const aiSettingsHeadingId = 'ai-settings-heading'
export const browserSettingsRoute = '#/settings/browser'
export const browserSettingsTriggerId = 'open-browser-settings'
export const browserSettingsHeadingId = 'browser-settings-heading'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  window.addEventListener('popstate', onChange)
  return () => {
    window.removeEventListener('hashchange', onChange)
    window.removeEventListener('popstate', onChange)
  }
}

function serverRoute(): boolean {
  return false
}

function useSettingsRoute(route: string, headingId: string, triggerId: string) {
  const isRoute = () => window.location.hash === route
  const open = useSyncExternalStore(subscribe, isRoute, serverRoute)
  const wasOpen = useRef(false)
  const restoreFocus = useRef(true)

  useLayoutEffect(() => {
    // 从一个设置页切到另一个设置页时，焦点交给新页面的标题。
    const leftSettings = !window.location.hash.startsWith('#/settings/')
    if (open || (wasOpen.current && restoreFocus.current && leftSettings)) {
      document.getElementById(open ? headingId : triggerId)?.focus({ preventScroll: true })
    }
    wasOpen.current = open
    restoreFocus.current = true
  }, [open, headingId, triggerId])

  function show(): void {
    if (isRoute()) return
    window.history.pushState({ fromRailmarkWorkspace: true }, '', route)
    window.dispatchEvent(new Event('hashchange'))
  }

  function close(focus = true): void {
    if (!isRoute()) return
    restoreFocus.current = focus
    if (window.history.state?.fromRailmarkWorkspace) {
      window.history.back()
    } else {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      window.dispatchEvent(new Event('hashchange'))
    }
  }

  return { open, show, close }
}

export function useAISettingsRoute() {
  return useSettingsRoute(aiSettingsRoute, aiSettingsHeadingId, aiSettingsTriggerId)
}

export function useBrowserSettingsRoute() {
  return useSettingsRoute(browserSettingsRoute, browserSettingsHeadingId, browserSettingsTriggerId)
}
