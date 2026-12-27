import { useCallback, useEffect, useRef, useState } from 'react'
import { ensureCurrent, generation } from '../cloud/scope'
import { readableError } from '../utils'
import type { Room, RoomAction } from './room-model'

type Send = Extract<RoomAction, { action: 'send' }>
type Pending = { sessionId: string, action: Send, error?: string }

function getQueue(key: string): Pending[] {
  const queue = JSON.parse(localStorage.getItem(key) ?? '[]')
  if (!Array.isArray(queue) || queue.some(item => !item.sessionId || item.action?.action !== 'send' || !item.action.data.id))
    throw Error('本机群聊数据损坏')
  return queue
}

// A send remains durable until its server response arrives. Retrying always
// uses the original message UUID, including after an uncertain acknowledgement.
export function useOutbox(scope: string, epoch: number, cloud: boolean, rooms: Record<string, Room>,
  commit: (id: string, action: RoomAction) => Promise<void>) {
  const key = scope + ':outbox'
  const [pending, setPending] = useState<{ key: string, queue: Pending[] }>()
  const latest = useRef({ rooms, commit })
  latest.current = { rooms, commit }
  const refresh = useCallback(() => {
    if (epoch === generation()) setPending({ key, queue: getQueue(key) })
  }, [key, epoch])
  const update = useCallback((change: (queue: Pending[]) => Pending[]) => {
    ensureCurrent(epoch)
    const queue = change(getQueue(key))
    localStorage.setItem(key, JSON.stringify(queue))
    refresh()
  }, [key, epoch, refresh])
  const locked = useCallback(async (task: () => Promise<void>) => {
    if (navigator.locks) await navigator.locks.request(key, task)
    else await task()
  }, [key])

  const replay = useCallback((retryId?: string) => locked(async () => {
    ensureCurrent(epoch)
    const blocked = new Set<string>()
    for (const item of getQueue(key)) {
      const { action, sessionId } = item
      const { id } = action.data
      if (blocked.has(sessionId) || !latest.current.rooms[sessionId]) continue
      if (item.error && retryId !== id) {
        blocked.add(sessionId)
        continue
      }
      try {
        await latest.current.commit(sessionId, action)
        update(queue => queue.filter(m => m.action.data.id !== id))
      } catch (error) {
        if (epoch !== generation()) return
        const reason = readableError(error)
        const offline = !navigator.onLine || /network|fetch|timeout|connection|abort|离线|网络/i.test(reason)
        if (!offline || item.error)
          update(queue => queue.map(m => m.action.data.id === id ? { ...m, error: offline ? undefined : reason } : m))
        blocked.add(sessionId)
      }
    }
  }), [epoch, key, locked, update])

  const available = Object.keys(rooms).sort().join(',')
  useEffect(() => {
    if (!cloud) return
    const kick = () => void replay().catch(() => {})
    const sync = (event: StorageEvent) => { if (event.key === key) refresh() }
    refresh()
    kick()
    window.addEventListener('storage', sync)
    window.addEventListener('online', kick)
    const timer = window.setInterval(kick, 15000)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('online', kick)
      window.clearInterval(timer)
    }
  }, [available, cloud, key, refresh, replay])

  return {
    outbox: cloud && pending?.key === key ? pending.queue : [],
    enqueue: async (sessionId: string, action: Send) => {
      await locked(async () => update(queue => {
        const existing = queue.find(item => item.action.data.id === action.data.id)
        if (!existing) return [...queue, { sessionId, action }]
        if (existing.sessionId !== sessionId || JSON.stringify(existing.action.data) !== JSON.stringify(action.data))
          throw Error('消息编号已使用')
        return queue
      }))
      await replay()
    },
    discard: (id: string) => locked(async () => update(queue => queue.filter(item => item.action.data.id !== id))),
    retry: replay,
  }
}
