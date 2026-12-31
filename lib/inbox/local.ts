import { isDesktopRuntime } from '../cloud/runtime'
import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { t } from '../i18n'
import { Tracker } from '../mygo-tracker'
import { locked } from '../planning/web'
import { inboxMember } from './model-pending'
import type { ReviewEvent } from './types'

interface LocalInbox {
  events: ReviewEvent[]
  readIds: string[]
}

export function localInboxKey(scope: string, actorId: number) {
  return 'railmark.inbox.v1:' + scope + ':' + actorId
}

// Keep the same metadata-only shape as SQLite. An old page must not roll
// back an outcome or a read receipt just because it still sees the gate.
function mergeWeb(key: string, events: ReviewEvent[], seen: string[]): LocalInbox {
  const raw = localStorage.getItem(key)
  const stored: LocalInbox = raw ? JSON.parse(raw) : { events: [], readIds: [] }
  const records = new Map(stored.events.map(row => [row.id, row]))
  const read = new Set(stored.readIds)
  for (const event of events) {
    const { id, kind, requirementId, createdAt, sessionId, messageId, revision, status, actorId, outcome } = event
    const previous = records.get(id)
    const readAt = previous?.readAt || event.readAt
    if (readAt) read.add(id)
    records.set(id, previous
      ? { ...previous, outcome: previous.outcome ?? outcome, readAt }
      : { id, kind, requirementId, createdAt, sessionId, messageId, revision, status, actorId, outcome, readAt })
  }
  const now = new Date().toISOString()
  for (const id of seen) {
    const row = records.get(id)
    if (row && !row.readAt) records.set(id, { ...row, readAt: now })
    if (row || id.startsWith('group:') || id.startsWith('activity:')) read.add(id)
  }
  const data = { events: [...records.values()], readIds: [...read] }
  const next = JSON.stringify(data)
  if (next !== raw && (raw || records.size || read.size)) localStorage.setItem(key, next)
  return data
}

export async function localInbox(scope: string, actorId: number, events: ReviewEvent[], seen: string[] = []): Promise<LocalInbox> {
  if (!actorId) return { events: [], readIds: [] }
  const epoch = generation()
  function check() {
    ensureCurrent(epoch)
    const state = useTeamStore.getState()
    const team = state.teams.find(item => item.id === state.activeTeamId)
    if (team?.source !== 'local' || scopeKey(state) !== scope || inboxMember(state)?.id !== actorId)
      throw new Error(t('工作区已切换，已取消旧操作'))
    return team
  }
  const team = check()
  if (isDesktopRuntime()) {
    if (!team.spaceKey) throw new Error(t('本地资料缺少工作区身份'))
    const raw = await Tracker.localInbox(team.spaceKey, team.id, actorId, JSON.stringify({ events, seen }))
    check()
    return JSON.parse(raw)
  }
  const data = await locked(() => {
    check()
    return mergeWeb(localInboxKey(scope, actorId), events, seen)
  })
  check()
  return data
}
