'use client'

import { t } from './i18n'
import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}
function platform() {
  return window.mygo?.platform ?? 'web'
}
function usesCommand() {
  const native = platform()
  return native === 'darwin' || (native === 'web' && /Mac|iPhone|iPad/.test(navigator.platform))
}

export function usePlatform() {
  const mac = useSyncExternalStore(subscribe, usesCommand, () => false)
  const native = useSyncExternalStore(subscribe, platform, () => 'web' as const)
  return {
    native,
    chord: (key: string) => (mac ? '⌘' : 'Ctrl + ') + key,
    submit: mac ? 'Meta+Enter' : 'Control+Enter',
    openFolder: native === 'darwin' ? t('在 Finder 中打开') : native === 'win32' ? t('在文件资源管理器中打开') : t('打开所在文件夹'),
  }
}

export function composingKey(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === 229
}

// Keep Ctrl available on Macs with an external PC keyboard. Never consume AltGr.
export function primaryKey(event: KeyboardEvent) {
  return !event.defaultPrevented && !event.repeat && !composingKey(event) && !event.altKey && !event.shiftKey &&
    (event.ctrlKey || (event.metaKey && usesCommand()))
}
