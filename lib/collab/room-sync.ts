'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { useTeamStore } from '../cloud/team-store'
import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import { readableError } from '../utils'
import { fileRpc, readFile, uploadFile, uploadPreparedFile, type PreparedFile } from './room-files'
import { useOutbox } from './room-outbox'
import { useWorkspace } from '../workspace-store'
import { applyLocal, localRoom, messageAction, roomView } from './room-model'
import type { Room, RoomAction, RoomPreference, RoomRecord, RoomSnapshot } from './room-model'
import type { CollabView } from './types'

export type { Room, RoomMessage, RoomPreference } from './room-model'

type View = Pick<CollabView, 'sessions' | 'actors' | 'myActorId'>
type State = { key: string, snapshots: Record<string, RoomSnapshot>, error: string }

function loadLocal(key: string): Record<string, RoomRecord> {
  const data = JSON.parse(localStorage.getItem(key) ?? '{}')
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('本机群聊数据损坏')
  return data
}

function loadDraft(key: string, id: string) {
  try { return localStorage.getItem(key + ':draft:' + id) ?? undefined }
  catch { return undefined }
}

async function rpc(teamId: number, actorId: number, id: string, command?: RoomAction) {
  if (command?.action === 'file') return fileRpc(teamId, actorId, id, 'send', command.data)
  const { data, error } = await getSupabase().rpc('collab_room', {
    p_team: teamId, p_actor: actorId, p_session: id,
    p_action: command?.action ?? 'list', p_data: command?.data ?? {},
  })
  if (error) throw Error(error.message)
  return data
}

// A queued notification can outlive room membership. Re-read without marking the chat read.
export async function readRoomSnapshot(session: CollabView['sessions'][number], actorId: number, cloud: boolean): Promise<RoomSnapshot> {
  const { activeTeamId, actors } = useTeamStore.getState()
  if (cloud) return rpc(activeTeamId, actorId, session.id)
  const key = 'railmark.collab.rooms.' + JSON.stringify([scopeKey(), actorId])
  return localRoom(session, actors, actorId, loadLocal(key)[session.id])
}

export function useRooms({ sessions, actors, myActorId }: View) {
  const scope = useTeamStore(scopeKey)
  const workspace = useWorkspace(s => s.data)
  const teamId = useTeamStore(s => s.activeTeamId)
  const cloud = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId)?.source === 'cloud')
  const key = 'railmark.collab.rooms.' + JSON.stringify([scope, myActorId])
  const epoch = generation()
  const [state, setState] = useState<State>({ key: '', snapshots: {}, error: '' })
  const [change, refreshLocal] = useState(0)
  const refresh = useRef<() => Promise<void>>(async () => {})
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const sessionIds = JSON.stringify(sessions.map(s => [s.id, s.revision]).sort())
  const local = useMemo(() => {
    if (cloud || !myActorId) return {}
    try { return loadLocal(key) }
    catch { return {} }
  }, [cloud, key, myActorId, change])

  useEffect(() => {
    if (!teamId || !myActorId) return
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key?.startsWith(key + ':draft:')) refreshLocal(value => value + 1)
    }
    window.addEventListener('storage', onStorage)
    if (!cloud) return () => window.removeEventListener('storage', onStorage)
    let closed = false
    const pending = new Set<string>()
    let loading: Promise<void> | undefined
    const drain = async () => {
      try {
        while (pending.size && !closed) {
          const next = pending.has('') ? '' : pending.values().next().value!
          if (next) pending.delete(next)
          else pending.clear()
          const data = await rpc(teamId, myActorId, next)
          if (closed || generation() !== epoch) return
          const incoming = next ? { [next]: data } : data
          setState(old => {
            const previous = old.key === key ? old.snapshots : {}
            const snapshots = next ? { ...previous } : {}
            for (const [sid, value] of Object.entries<RoomSnapshot>(incoming)) {
              snapshots[sid] = previous[sid]?.version > value.version ? previous[sid] : value
            }
            return { key, snapshots, error: '' }
          })
        }
      } catch (error) {
        if (!closed && generation() === epoch) {
          setState(old => ({ key, snapshots: old.key === key ? old.snapshots : {}, error: readableError(error) }))
        }
      } finally {
        loading = undefined
      }
    }
    const reload = (id = '') => {
      if (closed) return Promise.resolve()
      pending.add(id)
      return loading ??= drain()
    }
    refresh.current = () => reload()
    const sb = getSupabase()
    const channel = sb.channel('collab-rooms:' + teamId + ':' + crypto.randomUUID())
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'collab_room_updates', filter: 'team_id=eq.' + teamId,
      }, event => {
        const id = 'session_id' in event.new ? event.new.session_id : ''
        void reload(id)
      }).subscribe()
    const retry = window.setInterval(refresh.current, 30000)
    const online = refresh.current
    window.addEventListener('online', online)
    return () => {
      closed = true
      window.clearInterval(retry)
      window.removeEventListener('online', online)
      window.removeEventListener('storage', onStorage)
      void sb.removeChannel(channel)
    }
  }, [teamId, myActorId, key, cloud, epoch])

  useEffect(() => { if (cloud && sessionIds !== '[]') refresh.current() }, [cloud, sessionIds])

  const rooms = useMemo(() => {
    const result: Record<string, Room> = Object.create(null)
    if (!myActorId) return result
    for (const session of sessions) {
      const snapshot = cloud ? (state.key === key ? state.snapshots[session.id] : undefined)
        : localRoom(session, actors, myActorId, local[session.id])
      if (!snapshot) continue
      const req = workspace?.requirements.find(r => r.id === session.requirementId)
      const readOnly = !req || req.state === 'canceled' ||
        !!workspace?.requirements.some(r => r.id === req.parentId && r.state === 'canceled') ||
        !!workspace?.versions.some(v => v.id === req.versionId && v.state === 'released')
      result[session.id] = roomView({ ...snapshot, readOnly, canInvite: snapshot.canInvite && !readOnly },
        myActorId, loadDraft(key, session.id))
    }
    return result
  }, [sessions, actors, myActorId, cloud, state, key, local, change, workspace])

  const commit = useCallback(async (id: string, command: RoomAction, signal?: AbortSignal) => {
    try {
      signal?.throwIfAborted()
      ensureCurrent(epoch)
      if (!teamId || !myActorId || !sessionsRef.current.some(s => s.id === id)) throw Error('群聊不可用')
      if (['file', 'send', 'remove', 'invite'].includes(command.action) && (!rooms[id] || rooms[id].readOnly))
        throw Error('当前需求已只读')
      if (command.action === 'prefer') {
        const { draft, ...data } = command.data
        if (draft !== undefined) {
          const draftKey = key + ':draft:' + id
          if (draft) localStorage.setItem(draftKey, draft)
          else localStorage.removeItem(draftKey)
          refreshLocal(value => value + 1)
        }
        if (!Object.keys(data).length) return
        if (cloud && 'pinnedAt' in data && !data.pinnedAt) Object.assign(data, { pinnedAt: null })
        command = { action: 'prefer', data }
      }
      if (cloud) {
        const snapshot = await rpc(teamId, myActorId, id, command)
        ensureCurrent(epoch)
        setState(old => {
          const previous = old.key === key ? old.snapshots : {}
          if (previous[id]?.version > snapshot.version) return old
          return { key, snapshots: { ...previous, [id]: snapshot }, error: '' }
        })
      } else {
        const write = () => {
          signal?.throwIfAborted()
          ensureCurrent(epoch)
          const session = sessionsRef.current.find(s => s.id === id)
          if (!session) throw Error('群聊不可用')
          const records = loadLocal(key)
          const room = localRoom(session, actors, myActorId, records[id])
          const record = applyLocal(session, room, myActorId, command, actors)
          localStorage.setItem(key, JSON.stringify({ ...records, [id]: record }))
          refreshLocal(value => value + 1)
        }
        if (navigator.locks) await navigator.locks.request(key, write)
        else write()
      }
    } catch (error) {
      if (!signal?.aborted && generation() === epoch)
        setState(old => ({ key, snapshots: old.key === key ? old.snapshots : {}, error: readableError(error) }))
      throw error
    }
  }, [epoch, key, teamId, cloud, actors, myActorId, rooms])

  const { outbox, discard, enqueue, retry } = useOutbox(key, epoch, cloud, rooms, commit)
  return {
    rooms, cloud, error: state.key === key ? state.error : '',
    refresh: () => refresh.current(),
    initialized: !cloud || !myActorId || !sessions.length || state.key === key,
    outbox, discard, retry,
    fileScope: JSON.stringify([key, epoch]),
    sendFile: (id: string, file: File) => uploadFile(key, id, file, cloud, epoch, commit),
    sendPreparedFile: (id: string, file: PreparedFile, signal: AbortSignal) =>
      uploadPreparedFile(key, id, file, cloud, epoch, commit, signal),
    readFile: (id: string, message: Room['messages'][number]) => {
      if (!teamId || !rooms[id]?.isMember || !rooms[id].messages.some(m => m.id === message.id)) throw Error('附件不存在')
      return readFile(key, id, message, cloud, epoch, teamId, myActorId)
    },
    send: async (id: string, text: string, replyTo?: string, messageId?: string) => {
      if (!rooms[id]) throw Error('群聊正在同步')
      const action = messageAction(rooms[id], actors, cloud ? sanitizeHumanText(text) : text, replyTo)
      if (messageId && action.action === 'send') action.data.id = messageId
      if (cloud && action.action === 'send') return enqueue(id, action)
      await commit(id, action)
    },
    invite: (id: string, actorId: number) => commit(id, { action: 'invite', data: { actorId } }),
    remove: (id: string, actorId: number) => commit(id, { action: 'remove', data: { actorId } }),
    read: (id: string, through: number) => commit(id, { action: 'read', data: { through } }),
    prefer: (id: string, data: RoomPreference) => commit(id, { action: 'prefer', data }),
  }
}
