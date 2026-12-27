import { ensureCurrent } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { ledgerCache, lostConflicts, terminalFailure, type Cache } from './ledger-cache'
import type { LedgerCommand, LedgerRecord, LedgerScope } from './ledger'

import { deliveryLeases } from './delivery-lease'
export { checkDeliveryLease } from './delivery-lease'

export interface SyncConflict<T = LedgerRecord> {
  local: T
  remote?: T
  reason: string
  canMerge: boolean
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_, item) => !item || typeof item !== 'object' || Array.isArray(item)
    ? item : Object.fromEntries(Object.keys(item).sort().map(k => [k, item[k]])))
}

function same(a: LedgerRecord, b: LedgerRecord) {
  return stable({ ...a, lease: undefined }) === stable({ ...b, lease: undefined })
}

export function cloudLedger<T extends LedgerRecord>(scope: LedgerScope, key: string, epoch: number) {
  const { read, write } = ledgerCache<T>(key, epoch)
  const leases = new Map<string, { token: string, revision: number, uncertain: boolean, lost?: Error }>()
  let hasPending = false
  let conflicts: SyncConflict<T>[] = []
  let offline = false
  let syncError = ''

  async function rpc(command: LedgerCommand<T>): Promise<T[]> {
    ensureCurrent(epoch)
    const request = getSupabase().rpc('collab_ledger', {
      p_team: scope.teamId, p_actor: scope.actorId, p_action: command.action,
      p_id: command.id ?? '', p_expected: command.revision ?? 0,
      p_snapshot: command.snapshot ?? null, p_token: command.token ?? '',
    })
    const { data, error } = await Promise.resolve(request).catch((cause: unknown) => {
      if (cause instanceof Error && !isLeaseConflict(cause) && networkFailure(cause.message)) throw new NetworkError()
      throw cause
    })
    ensureCurrent(epoch)
    if (error) {
      const failure = new Error(error.message)
      if (!error.code && !isLeaseConflict(failure) && networkFailure(error.message)) throw new NetworkError()
      throw failure
    }
    return data
  }

  async function resume(id: string, token: string, revision: number) {
    try {
      await rpc({ action: 'renew', id, token, revision })
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('[LEASE_EXPIRED]')) throw error
      await rpc({ action: 'acquire', id, token, revision })
    }
  }

  async function save(command: LedgerCommand<T>) {
    try {
      return await rpc(command)
    } catch (error) {
      const { id, token, revision } = command
      if (!id || !token || revision === undefined || !(error instanceof Error) ||
          !error.message.includes('[LEASE_EXPIRED]')) throw error
      await rpc({ action: 'acquire', id, token, revision })
      return rpc(command)
    }
  }

  function markLost(cache: Cache<T>, id: string, error: Error) {
    const lease = leases.get(id)
    if (lease) lease.lost = error
    const queued = cache.queue.filter(item => item.leased && item.snapshot.id === id)
    if (!queued.length) return
    for (const item of queued) item.lostLease = error.message
    write(cache, true)
  }

  async function replay(cache: Cache<T>, only?: string) {
    const waiting = cache.queue.filter(item => !only || item.snapshot.id === only)
    if (!waiting.length) return
    const remote = await rpc({ action: 'list' })
    const blocked = new Map<string, string>()
    // Once another executor owns a turn, even an expired replacement lease
    // cannot authorize replay of the previous executor's terminal snapshot.
    for (const pending of waiting) {
      if (pending.lostLease) blocked.set(pending.snapshot.id, pending.lostLease)
    }
    for (const pending of waiting) {
      const { snapshot, leased } = pending
      const { id, revision } = snapshot
      try {
        const server = remote.find(row => row.id === id)
        // A successful write may lose its response. Check it before acquiring
        // at an obsolete revision, including after the original lease expired.
        const applied = server && same(server, { ...snapshot, revision: revision + 1 })
        if (!applied && blocked.has(id)) continue
        if (!applied && server && server.revision > revision)
          throw Error('[CAS_CONFLICT] 协作版本冲突，请对照最新版本后合并')
        if (!applied) {
          const current = leased ? leases.get(id) : undefined
          const temporary = leased && !current
          const token = temporary ? crypto.randomUUID() : current?.token
          if (current) {
            await resume(id, current.token, revision)
            current.uncertain = false
          } else if (temporary) await rpc({ action: 'acquire', id, revision, token })
          // Cleanup must not mask a rejected write or requeue an acknowledged one.
          await rpc({ action: 'save', id, revision, snapshot, token })
            .finally(() => temporary ? rpc({ action: 'release', id, token }).catch(() => {}) : undefined)
        }
        cache.queue.splice(cache.queue.indexOf(pending), 1)
        if (!cache.queue.some(item => item.snapshot.id === id)) blocked.delete(id)
        write(cache)
      } catch (e) {
        if (e instanceof NetworkError) throw e
        if (leased && isLoss(e)) markLost(cache, id, e)
        blocked.set(id, e instanceof Error ? e.message : '协作待同步')
      }
    }
    conflicts = conflicts.filter(c => only && c.local.id !== only)
    for (const [id, reason] of blocked) {
      const local = cache.rows.find(row => row.id === id)!
      const queued = cache.queue.filter(item => item.snapshot.id === id)
      conflicts.push({ local, reason, remote: remote.find(row => row.id === id),
        canMerge: queued.every(item => !item.leased && !!item.base) })
    }
    if (only && blocked.has(only)) throw Error(blocked.get(only))
  }

  // Discard is explicit. Merge only user-authored names and appended comments.
  // Never transplant generated documents or advance another device's gate.
  async function resolve(conflict: SyncConflict<T>, merge: boolean) {
    ensureCurrent(epoch)
    const cache = read()
    const { local, remote } = conflict
    const id = local.id
    const pending = cache.queue.filter(item => item.snapshot.id === id)
    const current = cache.rows.find(row => row.id === id)
    const server = (await rpc({ action: 'list' })).find(row => row.id === id)
    if (!pending.length || !current || !same(current, local) ||
        (server ? !remote || !same(server, remote) : !!remote))
      throw Error('会话已变化，请刷新后再核对')
    let next = server
    if (merge) {
      const base = pending[0].base
      if (!server || !base || pending.some(item => item.leased || !item.base)) throw Error('只能合并会话名与批注')
      const added = local.comments.slice(base.comments).filter(c => !server.comments.some(v => stable(v) === stable(c)))
      const snapshot = { ...server, name: local.name === base.name ? server.name : local.name,
        comments: [...server.comments, ...added], updatedAt: new Date().toISOString() }
      delete snapshot.lease
      await rpc({ action: 'save', snapshot, revision: server.revision, id })
      next = { ...snapshot, revision: server.revision + 1 }
    }
    cache.queue = cache.queue.filter(item => item.snapshot.id !== id)
    cache.rows = cache.rows.filter(row => row.id !== id)
    if (next) cache.rows.push(next)
    write(cache)
    hasPending = !!cache.queue.length
    conflicts = conflicts.filter(c => c.local.id !== id)
  }

  async function confirmExecution(session: Pick<T, 'id' | 'revision'>, token: string) {
    const { id, revision } = session
    const lease = leases.get(id)
    if (!lease || lease.token !== token || lease.revision !== revision)
      throw Error('协作执行租约失效')
    if (read().queue.some(item => item.snapshot.id === id)) throw Error('协作会话待同步，请联网后再执行')
    if (lease.lost) throw lease.lost
    // A stage must start with a server-confirmed lease at this exact revision.
    lease.uncertain = true
    await rpc({ action: 'renew', id, revision, token }).catch(error => {
      if (isLoss(error)) lease.lost = error
      throw error
    })
    lease.uncertain = false
  }

  async function transact(command: LedgerCommand<T>) {
    const cache = read()
    const { action, id, snapshot, token } = command
    if (action === 'list') conflicts.push(...lostConflicts(cache, conflicts))
    const lease = id ? leases.get(id) : undefined
    const owned = !!token && action !== 'acquire'
    let queued = false
    if (owned && lease?.token !== token) throw Error('协作执行租约无效')
    const lost = cache.queue.find(item => item.snapshot.id === id && item.lostLease)
    // The interrupted executor may record its final failure locally. Never resume or replay it.
    if (lost && action !== 'release') {
      const reason = Error(lost.lostLease)
      if (!owned || !lease || !terminalFailure(cache, snapshot)) throw reason
      lease.lost = reason
    }
    try {
      if (lease?.lost && owned && action !== 'release') throw lease.lost
      if (action !== 'release') await replay(cache, id)
      if (id && lease && owned && action !== 'release') {
        if (action === 'renew' || lease.uncertain) {
          await resume(id, lease.token, lease.revision)
          lease.uncertain = false
        }
        if (action === 'renew') return []
      }
      const rows = action === 'save' ? await save(command) : await rpc(command)
      if (action === 'list') {
        offline = false
        syncError = ''
        const pending = new Set(cache.queue.map(item => item.snapshot.id))
        cache.rows = [...rows.filter(row => !pending.has(row.id)), ...cache.rows.filter(row => pending.has(row.id))]
        for (const c of conflicts) c.remote = rows.find(row => row.id === c.local.id)
      }
      if (action === 'acquire' && id && token) {
        leases.set(id, { token, revision: command.revision!, uncertain: false })
        deliveryLeases.set(id, { token, check: revision => locked(() => confirmExecution({ id, revision }, token)) })
        if (command.base && !cache.rows.some(row => row.id === id)) cache.rows.push(command.base)
      }
    } catch (error) {
      const network = error instanceof NetworkError
      if (network) offline = true
      if (snapshot?.messages.at(-1)?.intervention && snapshot.messages.length > (cache.rows.find(row => row.id === id)?.messages.length ?? 0)) throw error
      if (lease && owned) lease.uncertain = true
      if (id && lease && owned && isLoss(error)) markLost(cache, id, error)
      if (action === 'renew' && lease && !network && error instanceof Error) lease.lost = error
      if (network && (action === 'acquire' || snapshot?.revision === 0)) throw Error('本机离线，连接恢复后才能领取执行租约或创建协作')
      if (action === 'list' && cache.queue.length && !network) {
        offline = true
        syncError = error instanceof Error ? error.message : '协作待同步，无法自动合并'
        return cache.rows
      }
      if (action === 'release' && (network || isLeaseConflict(error))) return []
      if (!network && !(snapshot && lease && owned && (lease.lost || isLeaseConflict(error)))) throw error
      if (snapshot) {
        const current = cache.rows.find(row => row.id === id)
        if ((owned ? lease?.revision : current?.revision ?? 0) !== snapshot.revision)
          throw Error('协作版本冲突，请对照最新版本后合并')
        if (current?.lease && Date.parse(current.lease.expiresAt) > Date.now() && !token) {
          throw Error(current.lease.owner + ' 正在本机执行' + current.lease.stage)
        }
        cache.queue.push({ snapshot, leased: owned, lostLease: lease?.lost?.message,
          base: current && { name: current.name, comments: current.comments.length } })
        queued = true
        if (!network) syncError = error instanceof Error ? error.message : '协作待同步'
      }
    } finally {
      if (action === 'release' && id && owned) {
        leases.delete(id)
        deliveryLeases.delete(id)
      }
      hasPending = cache.queue.length > (queued ? 1 : 0)
    }
    if (snapshot) {
      cache.rows = cache.rows.filter(row => row.id !== id)
      const local = { ...snapshot, revision: snapshot.revision + 1 }
      cache.rows.push(local)
      write(cache, queued)
      hasPending = !!cache.queue.length
      if (owned && lease) lease.revision = local.revision
      if (lease?.lost) {
        const remote = conflicts.find(c => c.local.id === id)?.remote
        conflicts = [...conflicts.filter(c => c.local.id !== id), { local, remote, reason: lease.lost.message, canMerge: false }]
      } else {
        for (const c of conflicts) if (c.local.id === id) c.local = local
      }
    } else write(cache)
    return cache.rows.filter(row => row.id !== id || action === 'list')
  }

  function locked<R>(fn: () => Promise<R>) {
    return navigator.locks ? navigator.locks.request(key, fn) : fn()
  }

  return {
    conflicts: () => conflicts,
    resolve: (conflict: SyncConflict<T>, merge: boolean) => locked(() => resolve(conflict, merge)),
    offline: () => offline || hasPending || [...leases.values()].some(lease => lease.uncertain),
    confirmExecution: (session: T, token: string) => locked(() => confirmExecution(session, token)),
    syncError: () => syncError,
    transact: (command: LedgerCommand<T>) => locked(() => transact(command)),
  }
}

function isLoss(error: unknown): error is Error {
  return error instanceof Error && /\[(LEASE_HELD|CAS_CONFLICT)\]/.test(error.message)
}

function isLeaseConflict(error: unknown) {
  return error instanceof Error && /\[(LEASE_EXPIRED|LEASE_HELD|CAS_CONFLICT)\]/.test(error.message)
}

function networkFailure(message: string) {
  return /fetch|network|timeout|connection|abort/i.test(message)
}

class NetworkError extends Error {
  constructor() { super('云端连接中断，请联网后重试') }
}
