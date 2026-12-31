'use client'

import { useEffect, useEffectEvent, useRef } from 'react'
import { generation, subscribeScope } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { Tracker, events } from '../mygo-tracker'
import { type DesktopCategory, type DesktopSettings, notificationScope, reportStatus, useDesktopSettings } from './desktop-settings'
import type { InboxItem } from './types'

interface Feed {
  items: InboxItem[]
  ready: boolean
  loading?: boolean
  preferencesKey: string
  onOpen: (id?: string) => void
}

interface Snapshot {
  preferences: string
  ids: Set<string>
  eligible: string
}

interface Entry {
  id: string
  category: DesktopCategory
  notify: boolean
}

function snapshot(items: InboxItem[], prefs: DesktopSettings, preferencesKey: string, before?: Snapshot) {
  const preferences = JSON.stringify([preferencesKey, prefs])
  const active = !document.hidden && (window.mygo?.windowActive ?? document.hasFocus())
  const incremental = before?.preferences === preferences && !active
  const entries: Entry[] = []
  const ids = new Set<string>()
  for (const { id, unread, desktop, pending } of items) {
    if (ids.has(id)) continue
    ids.add(id)
    if (!unread || !desktop || !prefs[desktop] || (desktop === 'tasks' && !pending)) continue
    entries.push({ id, category: desktop, notify: incremental && !before.ids.has(id) })
  }
  // Do not pass titles, user names or source records to the desktop bridge.
  const eligible = JSON.stringify(entries.map(entry => [entry.id, entry.category]))
  return { next: { ids, preferences, eligible }, entries }
}

// Serialize snapshots so a slow bridge acknowledgement can't reinstate an old set of recipients.
let sync = Promise.resolve()
function submit(scope: string, entries: Entry[]) {
  const epoch = generation()
  sync = sync.then(async () => {
    if (scope && (generation() !== epoch || scope !== notificationScope())) return
    const state = await Tracker.syncNotifications(scope, JSON.stringify(entries))
    if (state !== 'supported' && epoch === generation()) reportStatus(scope, state)
  }).catch(() => {
    if (epoch === generation()) reportStatus(scope, 'failed')
  })
}

export function useDesktopNotifications({ items, ready, loading = !ready, preferencesKey, onOpen }: Feed) {
  const { desktop, scope, prefs } = useDesktopSettings()
  const cloud = useTeamStore(s => s.teams.some(t => t.id === s.activeTeamId && t.source === 'cloud'))
  const before = useRef<Snapshot | undefined>(undefined)
  const pending = useRef('')
  const click = useEffectEvent((raw: string) => {
    if (!scope || loading) {
      pending.current = raw
      return
    }
    pending.current = ''
    let id: string | undefined = ''
    try {
      const target = JSON.parse(raw)
      if (ready && prefs.enabled && target?.scope === scope && scope === notificationScope()) {
        if (target.id === undefined) id = undefined // open the unread filter
        else if (typeof target.id === 'string' && items.some(item => item.id === target.id)) id = target.id
      }
    } catch { /* An unrecognized click can only open the current safe landing page. */ }
    onOpen(id)
  })
  const status = useEffectEvent((value: string) => {
    try {
      const event = JSON.parse(value)
      if (event.scope === scope) reportStatus(scope, event.status)
    } catch { /* Invalid or obsolete IPC responses carry no permission information. */ }
  })

  useEffect(() => {
    if (!desktop) return
    let mounted = true
    const offClick = events.notificationsClick.on(click)
    const offStatus = events.notificationsStatus.on(status)
    void Tracker.notificationReady().then(raw => {
      if (mounted && raw) click(raw)
    }).catch(() => { if (mounted) reportStatus(notificationScope(), 'failed') })
    return () => {
      mounted = false
      offClick()
      offStatus()
    }
  }, [desktop])

  useEffect(() => {
    if (!desktop || !scope || !prefs.enabled) return
    const cancel = () => {
      before.current = undefined
      submit('', [])
    }
    const unsubscribe = subscribeScope(cancel)
    if (cloud) window.addEventListener('offline', cancel)
    return () => {
      unsubscribe()
      window.removeEventListener('offline', cancel)
      cancel()
    }
  }, [desktop, scope, prefs.enabled, cloud])

  useEffect(() => {
    if (!desktop || !scope) return
    if (!loading && pending.current) click(pending.current)
    if (!prefs.enabled) return
    if (!ready || (cloud && !navigator.onLine)) {
      if (before.current) submit('', [])
      before.current = undefined
      return
    }
    const { next, entries } = snapshot(items, prefs, preferencesKey, before.current)
    if (before.current?.eligible !== next.eligible) submit(scope, entries)
    before.current = next
  }, [desktop, scope, prefs, preferencesKey, cloud, ready, loading, items])
}
