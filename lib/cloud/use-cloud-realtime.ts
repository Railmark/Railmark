'use client'

import { t } from '../i18n'
import { useEffect } from 'react'
import { useWorkspace } from '../workspace-store'
import { readableError } from '../utils'
import { getSupabase } from './supabase-client'
import { membershipRemoved, useTeamStore } from './team-store'
import { generation, scopeKey } from './scope'
import { loadLocalTeamSnapshot, sliceLocalSnapshot } from './local-team-store'
import { DISCUSSION_CHANGED, INBOX_CHANGED, INBOX_INTERRUPTED, INBOX_RECONNECTED } from '../discussion/inbox'
import { scheduleRefresh } from './refresh'

export const CLOUD_LOGS_EVENT = 'railmark:cloud-logs-updated'

const WORKSPACE_TABLES = [
  'versions',
  'projects',
  'requirements',
  'deliveries',
  'business_lines',
  'business_line_versions',
  'version_assignments',
  'handoff_events',
]
const TEAM_TABLES = ['team_members', 'team_actors', 'team_squads', 'team_squad_actors', 'team_workflows']

export function useCloudRealtime(): void {
  const scope = useTeamStore(scopeKey)
  const cloud = useTeamStore(
    (s) => s.cloudConfigured && !!s.user && s.teams.some((t) => t.id === s.activeTeamId && t.source === 'cloud'),
  )

  useEffect(() => {
    const token = generation()
    let active = true
    const valid = () => active && token === generation()
    const workspace = scheduleRefresh(() => {
      if (valid())
        void useWorkspace
          .getState()
          .reload()
          .catch(() => {})
    })
    const team = scheduleRefresh(() => {
      if (valid())
        void useTeamStore
          .getState()
          .bootstrap()
          .then(() => {
            if (valid()) workspace.notify()
          })
    })
    if (!cloud) {
      const storage = (event: StorageEvent) => {
        if (event.key === 'railmark.web_workspace.v1:' + scope) workspace.notify()
        if (event.key === 'railmark.teams.v1' && valid()) {
          const { activeTeamId } = useTeamStore.getState()
          const snap = loadLocalTeamSnapshot()
          useTeamStore.setState(sliceLocalSnapshot(snap, activeTeamId))
        }
      }
      window.addEventListener('storage', storage)
      return () => {
        active = false
        workspace.cancel()
        window.removeEventListener('storage', storage)
      }
    }
    const sb = getSupabase()
    if (typeof sb.channel !== 'function') return
    const id = useTeamStore.getState().activeTeamId
    const filter = 'team_id=eq.' + id
    const channel = sb.channel('railmark-team-' + id + '-' + token)
    // Deleted membership rows only carry their primary key, so team_id cannot match.
    channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'team_members' }, ({ old }) => {
      if (valid()) void membershipRemoved(Number(old.id))
    })
    for (const table of [...WORKSPACE_TABLES, ...TEAM_TABLES]) {
      const notify = TEAM_TABLES.includes(table) ? team.notify : workspace.notify
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, notify)
    }
    channel.on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'teams', filter: 'id=eq.' + id },
      workspace.notify,
    )
    channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'requirement_logs', filter }, (payload) => {
      if (!valid()) return
      const requirementId = Number((payload.new as { requirement_id?: number }).requirement_id)
      if (requirementId) window.dispatchEvent(new CustomEvent(CLOUD_LOGS_EVENT, { detail: { requirementId } }))
    })
    const comments = scheduleRefresh(()=>{ if(valid()) window.dispatchEvent(new Event(DISCUSSION_CHANGED)) })
    const inbox = scheduleRefresh(()=>{ if(valid()) window.dispatchEvent(new Event(INBOX_CHANGED)) })
    channel.on('postgres_changes',{event:'*',schema:'public',table:'requirement_comments',filter},comments.notify)
    channel.on('postgres_changes',{event:'*',schema:'public',table:'discussion_notifications',filter},inbox.notify)
    channel.on('postgres_changes',{event:'*',schema:'public',table:'personal_inbox_updates',filter},inbox.notify)
    const sync = () => {
      comments.notify()
      inbox.notify()
      if (valid()) team.notify()
    }
    let interrupted = false
    const offline = () => {
      if (!valid()) return
      interrupted = true
      window.dispatchEvent(new Event(INBOX_INTERRUPTED))
      useWorkspace.setState({ error: t('实时同步中断，连接恢复后将重新核对。') })
    }
    channel.subscribe((status, problem) => {
      if (!valid()) return
      if (status === 'SUBSCRIBED') {
        if (interrupted) window.dispatchEvent(new Event(INBOX_RECONNECTED))
        interrupted = false
        sync()
      }
      else if (status === 'CHANNEL_ERROR' || status === 'CLOSED' || status === 'TIMED_OUT') {
        offline()
        if (problem) useTeamStore.setState({ error: readableError(problem) })
      }
    })
    window.addEventListener('offline', offline)
    window.addEventListener('online', sync)
    window.addEventListener('focus', sync)
    return () => {
      active = false
      workspace.cancel()
      team.cancel()
      comments.cancel()
      inbox.cancel()
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', sync)
      window.removeEventListener('focus', sync)
      void sb.removeChannel(channel)
    }
  }, [cloud, scope])
}
