import type { CollabSession, CollabView } from './types'
import type { Room } from './room-model'
import { mentionsOf } from './message-search'

type Preference = { pinnedAt?: number, archived?: boolean }
type Preferences = Record<string, Preference>
const unsaved = new Map<string, Preferences>()

export function queueKey(scope: string, actorId: number) {
  return 'railmark.collab.queue.' + JSON.stringify([scope, actorId])
}

export function readPreferences(key: string): Preferences {
  const fallback = unsaved.get(key)
  if (fallback) return fallback
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {}
    return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, Preference] => {
      const [, item] = entry
      if (!item || typeof item !== 'object') return false
      const { pinnedAt, archived } = item as Preference
      return (pinnedAt === undefined || Number.isFinite(pinnedAt)) &&
        (archived === undefined || typeof archived === 'boolean')
    }))
  } catch {
    return {}
  }
}

export function savePreference(key: string, current: Preferences, id: string, change: Preference) {
  const next = { ...current, [id]: { ...current[id], ...change } }
  if (!next[id].pinnedAt && next[id].archived === undefined) delete next[id]
  try {
    localStorage.setItem(key, JSON.stringify(next))
    unsaved.delete(key)
  } catch {
    // Keep personal choices across drawer remounts when storage is unavailable.
    unsaved.set(key, next)
  }
  return next
}

export function effectivePreferences(local: Preferences,
  roomData?: { cloud?: boolean, rooms: Record<string, { preference: Preference }> }) {
  const result = { ...local }
  for (const [id, room] of Object.entries(roomData?.rooms ?? {})) {
    // Cloud preferences are complete snapshots. A removed pin has no field.
    result[id] = roomData?.cloud ? room.preference : { ...local[id], ...room.preference }
  }
  return result
}

export function isArchived(session: CollabSession, preferences: Preferences) {
  return preferences[session.id]?.archived ?? session.status === 'completed'
}

type QueueView = Pick<CollabView, 'sessions' | 'actors' | 'myActorId' | 'session'>
export type QueueFilters = { filter: string, query: string, mine: boolean }

export function filtersForSession(view: QueueView, preferences: Preferences, rooms?: Record<string, Room>) {
  const { session } = view
  const filter = session && isArchived(session, preferences) ? 'archived' : 'active'
  const mine = !!rooms && queueRows(view, preferences, filter, '', rooms, true)
    .some(row => !session || row.id === session.id)
  return { filter, query: '', mine }
}

export function queueResults(view: QueueView, preferences: Preferences, filters: QueueFilters, rooms?: Record<string, Room>) {
  const { filter, query, mine } = filters
  const rows = filter === 'mentions' ? [] : queueRows(view, preferences, filter, query, rooms, mine)
  const term = query.trim().toLowerCase()
  const mentions = filter === 'mentions' ? mentionsOf(view.sessions, rooms ?? {}, view.myActorId)
    .filter(({ message, session }) => {
      const name = view.actors.find(actor => actor.id === message.actorId)?.displayName
      return [session.name, session.requirementKey, name, message.text].some(text => text?.toLowerCase().includes(term))
    }) : undefined
  const selected = mentions ? mentions.some(item => item.session.id === view.session?.id)
    : rows.some(row => row.id === view.session?.id)
  return { rows, mentions, selected, empty: !(mentions ?? rows).length }
}

export function queueRows(view: Pick<CollabView, 'sessions' | 'actors' | 'myActorId'>,
  preferences: Preferences, filter: string, query: string,
  rooms?: Record<string, { memberIds: number[], isMember: boolean, readThrough?: number,
    messages?: { received: boolean, mentions: number[], seq: number }[] }>, mine = false) {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean)
  const names = new Map(view.actors.map(actor => [actor.id, actor.displayName]))
  const rows = view.sessions.filter(session => {
    const room = rooms?.[session.id]
    if (mine && !room?.isMember && session.gate?.ownerActorId !== view.myActorId) {
      if (room || (session.creatorActorId !== view.myActorId && !session.stages.some(stage =>
        stage.actorId === view.myActorId || stage.approverId === view.myActorId ||
        Object.values(stage.targetActors ?? {}).includes(view.myActorId)))) return false
    }
    if (filter === 'decision') {
      if (session.status !== 'blocked' || session.gate?.ownerActorId !== view.myActorId) return false
    } else if (filter === 'mentions') {
      if (!room?.messages?.some(message => message.received && message.seq > (room.readThrough ?? 0) &&
        message.mentions.includes(view.myActorId))) return false
    } else if ((filter === 'archived') !== isArchived(session, preferences)) return false
    if (!terms.length) return true
    const members = new Set(room?.memberIds ?? session.stages.map(stage => stage.actorId))
    if (session.creatorActorId) members.add(session.creatorActorId)
    for (const stage of session.stages) if (stage.approverId) members.add(stage.approverId)
    if (session.gate) members.add(session.gate.ownerActorId)
    for (const message of session.messages) members.add(message.actorId)
    for (const comment of session.comments) members.add(comment.actorId)
    const text = [session.name, session.requirementKey, ...session.stages.map(stage => stage.title),
      ...Array.from(members, id => names.get(id))].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
  if (filter === 'archived') return rows
  const pinnedAt = (session: CollabSession) => isArchived(session, preferences) ? 0 : preferences[session.id]?.pinnedAt ?? 0
  return rows.sort((a, b) => pinnedAt(b) - pinnedAt(a))
}
