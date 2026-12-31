import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { generation, scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollab, useCollabList } from '@/lib/collab/store'
import { INBOX_CHANGED, INBOX_INTERRUPTED, INBOX_RECONNECTED, refreshInbox, useInbox } from '@/lib/discussion/inbox'
import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { localInboxKey } from '@/lib/inbox/local'
import { buildInbox, deriveReviewEvents, inboxCounts } from '@/lib/inbox/model'
import { inboxMember } from '@/lib/inbox/model-pending'
import { current, receipts, writeReadSnapshot, type Receipts } from '@/lib/inbox/receipts'
import type { InboxItem } from '@/lib/inbox/types'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { useNoticeSettings, useRoomData, useSeenStatus } from '../collab/rooms'

interface SyncState {
  identity: string
  snapshot?: Receipts
  error?: string
  commentsLoaded?: boolean
}
const empty: Receipts = { events: [], readIds: [] }

export function usePersonalInbox() {
  const locale = useLocale()
  const data = useWorkspace(s => s.data)
  const teamId = useTeamStore(s => s.activeTeamId)
  const actors = useTeamStore(s => s.actors)
  const actorId = useTeamStore(s => inboxMember(s)?.id ?? 0)
  const cloud = useTeamStore(s => s.teams.some(team => team.id === s.activeTeamId && team.source === 'cloud'))
  const account = useTeamStore(s => cloud ? s.user?.id : undefined)
  const scope = useTeamStore(scopeKey)
  const epoch = generation()
  const subject = useMemo(() => ({ scope, actorId, teamId, account, epoch }), [scope, actorId, teamId, account, epoch])
  const identity = JSON.stringify(subject)
  const sessions = useCollabList()
  const collabLoading = useCollab(s => s.loading)
  const offline = useCollab(s => s.offline)
  const roomData = useRoomData()
  const { settings } = useNoticeSettings(actorId)
  const { seen } = useSeenStatus(actorId)
  const { items: comments, error: commentError } = useInbox()
  const [sync, setSync] = useState<SyncState>({ identity })
  const [failures, setFailures] = useState<string[]>([])
  const [saving, setSaving] = useState(0)
  const [interrupted, setInterrupted] = useState(false)
  const sequence = useRef(0)
  const enabled = !!data && !!teamId && (!cloud || !!account)
  const events = useMemo(() => data && !cloud && actorId
    ? deriveReviewEvents({ data, actors, actorId, sessions, cloud }) : empty.events,
  [data, actors, actorId, sessions, cloud])
  const active = useRef(identity)
  active.current = identity
  const valid = useCallback(() => active.current === identity && current(subject), [identity, subject])
  const update = useCallback((patch: Partial<SyncState>) => {
    if (valid()) setSync(old => ({ ...(old.identity === identity ? old : { identity }), ...patch }))
  }, [valid, identity])

  const refreshHistory = useCallback(async (ids?: string[]) => {
    if (!enabled || !valid()) return false
    const n = ++sequence.current
    try {
      const snapshot = await receipts(subject, events, ids)
      if (n === sequence.current) update({ snapshot, error: '' })
      else if (ids && valid()) window.dispatchEvent(new Event(INBOX_CHANGED))
      return !ids || ids.every(id => snapshot.readIds.includes(id))
    } catch (err) {
      if (n === sequence.current) update({ error: readableError(err) })
      return false
    }
  }, [enabled, valid, subject, events, update])

  const refreshComments = useCallback(() => {
    if (enabled && account && valid()) return refreshInbox().then(() => update({ commentsLoaded: true }))
  }, [account, enabled, valid, update])
  const refresh = useCallback(() => {
    refreshComments()
    void refreshHistory()
  }, [refreshComments, refreshHistory])

  // Keep desktop delivery paused until every source has caught up. Normal
  // refreshes do not reset the desktop baseline.
  const recover = useEffectEvent(async () => {
    await Promise.allSettled([refreshComments(), refreshHistory(), roomData?.refresh(),
      useCollab.getState().refreshSessions?.(), useWorkspace.getState().reload()])
  })
  useEffect(() => {
    if (!enabled || !cloud) return
    let ticket = 0
    const pause = () => { ticket++; setInterrupted(true) }
    const resume = () => {
      pause()
      const n = ticket
      void recover().then(() => { if (n === ticket) setInterrupted(false) })
    }
    window.addEventListener(INBOX_INTERRUPTED, pause)
    window.addEventListener(INBOX_RECONNECTED, resume)
    window.addEventListener('offline', pause)
    window.addEventListener('online', resume)
    return () => {
      ticket++
      window.removeEventListener(INBOX_INTERRUPTED, pause)
      window.removeEventListener(INBOX_RECONNECTED, resume)
      window.removeEventListener('offline', pause)
      window.removeEventListener('online', resume)
    }
  }, [enabled, cloud, identity])
  useEffect(() => {
    setFailures([])
    setInterrupted(false)
    return () => { sequence.current++ }
  }, [identity])
  useEffect(() => {
    if (!enabled) return
    refresh()
    const storage = (event: StorageEvent) => {
      if (event.key === localInboxKey(scope, actorId)) void refreshHistory()
    }
    const timer = cloud ? window.setInterval(refresh, 60000) : undefined
    window.addEventListener(INBOX_CHANGED, refresh)
    window.addEventListener('focus', refresh)
    if (!cloud) window.addEventListener('storage', storage)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(INBOX_CHANGED, refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', storage)
    }
  }, [enabled, refresh, refreshHistory, actorId, scope, cloud])

  const state = sync.identity === identity ? sync : undefined
  const snapshot = state?.snapshot ?? empty
  const settingsKey = JSON.stringify(settings)
  const seenKey = JSON.stringify(seen)
  const rooms = roomData?.rooms
  const items = useMemo(() => !data || !enabled ? [] : buildInbox({
    data, actors, actorId, cloud, sessions, rooms: rooms ?? {}, settings, seen,
    comments: cloud ? comments : [], history: snapshot.events, readIds: new Set(snapshot.readIds),
  }), [enabled, data, actors, actorId, cloud, sessions, rooms, settingsKey, seenKey, comments, snapshot, locale])
  const counts = useMemo(() => inboxCounts(items), [items])
  const problems = [
    cloud && commentError && [t('评论提醒'), commentError],
    state?.error && [t('消息状态'), state.error],
    roomData?.error && [t('协作提醒'), roomData.error],
  ].filter((pair): pair is string[] => Array.isArray(pair))
  const loading = !data || enabled && ((!state?.snapshot && !state?.error) || (cloud && !state?.commentsLoaded) ||
    !!collabLoading || roomData?.initialized === false)
  const ready = enabled && !interrupted && !loading && !offline && !problems.length
  const preferencesKey = JSON.stringify([identity, settingsKey,
    Object.entries(rooms ?? {}).filter(([, r]) => r.preference.muted).map(([id]) => id).sort()])
  const mark = useCallback(async (rows: InboxItem[]) => {
    if (!rows.length || !valid()) return
    setSaving(n => n + 1)
    try {
      const failed = await writeReadSnapshot(rows, refreshHistory, refreshInbox, valid)
      const attempted = new Set(rows.map(row => row.id))
      if (valid()) setFailures(old => [...new Set([...old.filter(id => !attempted.has(id)), ...failed])])
    } finally {
      setSaving(n => n - 1)
    }
  }, [valid, refreshHistory])
  const retry = () => { refresh(); roomData?.refresh() }
  const failed = items.filter(row => row.unread && failures.includes(row.id))
  return { items, identity, ready, loading, problems, counts, preferencesKey, saving, failed, retry, mark, clearFailures: () => setFailures([]) }
}
