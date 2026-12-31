'use client'

import { useMemo, useSyncExternalStore } from 'react'
import { desktopProfile } from '../cloud/desktop-profile'
import { useIsDesktopRuntime } from '../cloud/runtime'
import { scopeKey } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import type { TeamStoreState } from '../cloud/team-state'
import { inboxMember } from './model-pending'
import type { InboxItem } from './types'

export type DesktopCategory = NonNullable<InboxItem['desktop']>
export type DesktopSettings = Record<DesktopCategory | 'enabled', boolean>
export type DesktopStatus = 'supported' | 'unsupported' | 'submitted' | 'denied' | 'failed' | 'timeout'

// A cloud member may still receive comment replies without a linked seat.
export function notificationScope(state: TeamStoreState = useTeamStore.getState()) {
  const team = state.teams.find(item => item.id === state.activeTeamId)
  const member = inboxMember(state)
  if (!team || (team.source === 'cloud' ? !state.user : !member)) return ''
  return JSON.stringify([desktopProfile()?.profile, scopeKey(state), state.user?.id, team.membershipId, member?.id])
}

function key(scope: string) {
  return 'railmark.notifications.v1:' + scope
}

const changed = 'railmark:desktop-notifications'

function subscribe(update: () => void) {
  window.addEventListener(changed, update)
  window.addEventListener('storage', update)
  return () => {
    window.removeEventListener(changed, update)
    window.removeEventListener('storage', update)
  }
}

function read(scope: string) {
  try { return scope ? localStorage.getItem(key(scope)) : null }
  catch { return null }
}

function settings(raw: string | null): DesktopSettings {
  try {
    const prefs = JSON.parse(raw ?? '{}')
    return {
      enabled: prefs.enabled === true,
      mentions: prefs.mentions !== false,
      tasks: prefs.tasks !== false,
      results: prefs.results === true,
    }
  } catch {
    return { enabled: false, mentions: true, tasks: true, results: false }
  }
}

export function saveDesktopSettings(scope: string, patch: Partial<DesktopSettings>) {
  if (!scope || notificationScope() !== scope) return false
  try {
    localStorage.setItem(key(scope), JSON.stringify({ ...settings(read(scope)), ...patch }))
    window.dispatchEvent(new Event(changed))
    return true
  } catch {
    return false
  }
}

export function useDesktopSettings() {
  const desktop = useIsDesktopRuntime()
  const scope = useTeamStore(state => desktop ? notificationScope(state) : '')
  const raw = useSyncExternalStore(subscribe, () => read(scope), () => null)
  const prefs = useMemo(() => settings(raw), [raw])
  return { scope, prefs, desktop }
}

// An asynchronous delivery can fail while the settings panel is closed.
let diagnostic: { scope: string, status: DesktopStatus } | undefined

export function reportStatus(scope: string, status: string) {
  if (!scope || scope !== notificationScope()) return
  if (status === 'supported' || status === 'submitted' || status === 'unsupported' || status === 'denied'
    || status === 'timeout' || status === 'failed') diagnostic = { scope, status }
  else diagnostic = { scope, status: 'failed' }
  if ((status === 'denied' || status === 'unsupported') && settings(read(scope)).enabled)
    saveDesktopSettings(scope, { enabled: false })
  window.dispatchEvent(new Event(changed))
}

export function useDesktopStatus(scope: string) {
  return useSyncExternalStore(subscribe, () => diagnostic?.scope === scope ? diagnostic.status : undefined, () => undefined)
}
