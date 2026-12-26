import { ensureCurrent } from '../cloud/scope'
import type { LedgerRecord } from './ledger'

interface Pending<T> {
  snapshot: T
  leased: boolean
  lostLease?: string
  base?: { name: string, comments: number }
}

export interface Cache<T> {
  rows: T[]
  queue: Pending<T>[]
}

export function terminalFailure<T extends LedgerRecord>(cache: Cache<T>, next?: T) {
  const local = cache.rows.find(row => row.id === next?.id)
  if (!next || !local || next.revision !== local.revision || next.runId !== local.runId) return false
  const plan = local.messages.at(-1)
  const failure = next.messages.at(-1)
  return plan?.type === 'plan' && failure?.type === 'failed' && next.messages.length === local.messages.length + 1 &&
    plan.actorId === failure.actorId && plan.stageIndex === failure.stageIndex && plan.commentIndex === failure.commentIndex
}

export function lostConflicts<T extends LedgerRecord>(cache: Cache<T>, known: { local: T }[]) {
  return cache.rows.flatMap(local => {
    if (known.some(c => c.local.id === local.id)) return []
    const pending = cache.queue.find(item => item.snapshot.id === local.id && item.lostLease)
    return pending?.lostLease ? [{ local, reason: pending.lostLease, canMerge: false }] : []
  })
}

export function ledgerCache<T extends LedgerRecord>(key: string, epoch: number) {
  let stored: string | null | undefined
  let memory = '{"rows":[],"queue":[]}'

  function read(): Cache<T> {
    try {
      const raw = localStorage.getItem(key)
      if (raw !== stored) {
        memory = raw ?? '{"rows":[],"queue":[]}'
        stored = raw
      }
    } catch {
      // The browser can deny storage access while the cloud remains available.
    }
    return JSON.parse(memory)
  }

  function write(cache: Cache<T>, pending = false) {
    ensureCurrent(epoch)
    const full = JSON.stringify(cache)
    try {
      localStorage.setItem(key, full)
      stored = full
    } catch {
      const clearing = !cache.queue.length && !!stored && JSON.parse(stored).queue.length > 0
      if (cache.queue.length || clearing) {
        // Keep the queue and the local versions needed for conflict review.
        const ids = new Set(cache.queue.map(item => item.snapshot.id))
        const compact = JSON.stringify({ queue: cache.queue, rows: cache.rows.filter(row => ids.has(row.id)) })
        try {
          localStorage.setItem(key, compact)
          stored = compact
        } catch {
          if (pending) throw Error('本机存储空间不足，待同步内容未保存')
          if (clearing) {
            localStorage.removeItem(key)
            stored = null
          }
        }
      }
    }
    memory = full
  }

  return { read, write }
}
