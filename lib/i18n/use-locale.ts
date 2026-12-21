'use client'

import { onLocaleChange } from 'mygo-runtime'
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react'
import {
  appLocale, browserLocale, DEFAULT_LOCALE, LANGUAGE_STORAGE_KEY,
  readWebLanguagePreference, resolveLocale, setAppLocale, subscribeToLocale,
} from '.'

export function useLocale() {
  return useSyncExternalStore(subscribeToLocale, () => appLocale, () => DEFAULT_LOCALE)
}

export function useDocumentLocale() {
  const locale = useLocale()
  useLayoutEffect(() => { document.documentElement.lang = locale }, [locale])
  useEffect(() => {
    if (window.mygo) {
      return onLocaleChange(tag => setAppLocale(resolveLocale([], tag)))
    }
    function sync(event: StorageEvent) {
      if (event.key === LANGUAGE_STORAGE_KEY || event.key === null) {
        setAppLocale(browserLocale(readWebLanguagePreference()))
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return locale
}
