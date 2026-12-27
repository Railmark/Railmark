'use client'

import { useEffect } from 'react'
import { isDesktopRuntime } from '../cloud/runtime'
import { scopeKey, generation } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { gitScope } from '../cloud/local-git-bridge'
import { useTeamStore } from '../cloud/team-store'
import { DISCUSSION_CHANGED } from '../discussion/inbox'
import { consultNode } from '../mygo-consult'
import type { DispatchMode } from '../dispatch'

export const NODES_CHANGED = 'railmark:consult-nodes'
export const pulseNow = () => window.dispatchEvent(new Event('railmark:consult-pulse'))

export function nodeScope(mode: DispatchMode) {
  return { teamId: useTeamStore.getState().activeTeamId, gitScope: gitScope(), mode }
}

// Heartbeats belong to the active desktop account, never to an open requirement.
// A signal contains only an ID. Claiming and executing happen in the desktop process.
function watch(mode: DispatchMode) {
  const token = generation()
  let stopped = false, running = 0, again = false
  let channel: ReturnType<ReturnType<typeof getSupabase>['channel']> | undefined
  let id = ''
  let timer: ReturnType<typeof setTimeout>
  const stale = () => stopped || generation() !== token
  async function poll(refresh = false) {
    if (stale()) return
    if (running >= 2 || (running && !id)) { again = true; return }
    running++
    clearTimeout(timer)
    try {
      const scope = nodeScope(mode)
      if (!id || refresh) {
        const local = await consultNode(scope, 'status')
        if (stale()) return
        if (id !== local.nodeId) {
          if (channel) void getSupabase().removeChannel(channel)
          id = local.nodeId
          if (!id) return
          channel = getSupabase().channel('dispatch:' + id)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'dispatch_signals',
              filter: 'node_id=eq.' + id }, () => void poll()).subscribe()
        }
      }
      if (!id) return
      const result = await consultNode(scope, 'pulse')
      if (stale()) return
      if (result.processed) {
        again = true
        window.dispatchEvent(new Event(DISCUSSION_CHANGED))
      }
    } catch {
      // Never retry an answer in JS. The next heartbeat only claims valid new work.
      id = ''
      if (channel) void getSupabase().removeChannel(channel)
      channel = undefined
    } finally {
      running--
      if (!stale()) {
        const delay = again ? 350 : id ? 15000 : 120000
        again = false
        clearTimeout(timer)
        timer = setTimeout(() => void poll(), delay)
      }
    }
  }
  const wake = () => void poll(true)
  window.addEventListener(NODES_CHANGED, wake)
  window.addEventListener('online', wake)
  window.addEventListener('railmark:consult-pulse', wake)
  wake()
  return () => {
    stopped = true
    clearTimeout(timer)
    if (channel) void getSupabase().removeChannel(channel)
    window.removeEventListener(NODES_CHANGED, wake)
    window.removeEventListener('online', wake)
    window.removeEventListener('railmark:consult-pulse', wake)
  }
}

export function useConsultNode() {
  const key = useTeamStore(scopeKey)
  const enabled = useTeamStore(s => s.initialized && s.user && s.teams.find(v => v.id === s.activeTeamId && v.source === 'cloud')?.role)
  useEffect(() => {
    if (!isDesktopRuntime() || !enabled) return
    const personal = watch('personal')
    const team = enabled === 'member' ? undefined : watch('team')
    return () => { personal(); team?.() }
  }, [key, enabled])
}
