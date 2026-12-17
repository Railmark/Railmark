'use client'

import { primaryKey, composingKey } from '../../../lib/platform'
import { useEffect } from 'react'
import type { View } from '../../../lib/types'
import { emptyVersionFilters, useVersionLists } from '../version/version-list-state'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return true
  return Boolean(target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]'))
}

export function useLinearShortcuts({
  enabled,
  settingsEnabled = false,
  view,
  versionId,
  onSearch,
  onSettings,
  onCreateRequirement,
}: {
  enabled: boolean
  settingsEnabled?: boolean
  view: View
  versionId: number
  onSearch: () => void
  onSettings?: () => void
  onCreateRequirement: () => void
}): void {
  useEffect(() => {
    if (!enabled && !settingsEnabled) return
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || composingKey(event) || event.repeat) return
      const key = event.key.toLowerCase()
      if (primaryKey(event) && event.key === ',' && onSettings && settingsEnabled) {
        if (document.querySelector('[role=alertdialog], [data-slot=dialog-content][data-state=open]')) return
        event.preventDefault()
        onSettings()
        return
      }
      if (!enabled) return
      if (primaryKey(event) && key === 'k') {
        if (document.querySelector('[role=alertdialog], [data-slot=dialog-content][data-state=open]')) return
        event.preventDefault()
        onSearch()
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isEditableTarget(event.target)) return
      if (key === 'c') {
        event.preventDefault()
        onCreateRequirement()
        return
      }
      if (key === 'b' && view === 'version' && versionId > 0) {
        event.preventDefault()
        const store = useVersionLists.getState()
        const current = store.filters[versionId] ?? emptyVersionFilters
        store.setFilters(versionId, { ...current, viewMode: current.viewMode === 'board' ? 'list' : 'board' })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, settingsEnabled, view, versionId, onSearch, onSettings, onCreateRequirement])
}
