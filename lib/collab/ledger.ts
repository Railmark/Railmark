import { Automation } from '../mygo-automation'
import { isDesktopRuntime } from '../cloud/runtime'
import { generation, scopeKey, ensureCurrent } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { getSupabase } from '../cloud/supabase-client'
import { sanitizeHumanText } from '../cloud/workflow-record-sanitize'
import type { CollabSession } from './types'
import { cloudLedger, type SyncConflict } from './ledger-cloud'
import { webLedger } from './ledger-web'

export interface LedgerScope {
  teamId: number
  spaceKey: string
  actorId: number
  cloud: boolean
}

export type LedgerRecord = CollabSession & {
  lease?: { owner: string, stage: string, expiresAt: string }
}

export interface LedgerCommand<T extends LedgerRecord> {
  action: 'list' | 'save' | 'acquire' | 'renew' | 'release'
  id?: string
  revision?: number
  snapshot?: T
  base?: T
  owner?: string
  token?: string
}

export function createCollabLedger<T extends LedgerRecord>(scope: LedgerScope) {
  const epoch = generation()
  const key = 'railmark.collab:' + scopeKey() + ':' + scope.actorId
  const desktop = isDesktopRuntime()
  const owner = useTeamStore.getState().actors.find(a => a.id === scope.actorId)?.displayName || '本机成员'
  const cloud = scope.cloud ? cloudLedger<T>(scope, key, epoch) : undefined
  const web = !desktop && !cloud ? webLedger<T>(key) : undefined
  const channelName = 'collab:' + key
  let pending = Promise.resolve()

  async function transact(request: LedgerCommand<T>): Promise<T[]> {
    ensureCurrent(epoch)
    if (cloud && request.snapshot) {
      // Only project the session DTO. The activity drawer never enters the ledger.
      const input = JSON.stringify(request.snapshot)
      const projected = desktop ? await Automation.projectAgentJSON(input) : input
      request.snapshot = JSON.parse(projected, (_, value) => typeof value === 'string' ? sanitizeHumanText(value) : value)
    }
    ensureCurrent(epoch)
    const rows = cloud ? await cloud.transact(request) : web ? await web(request)
      : JSON.parse(await Automation.collabLedger(scope.spaceKey, scope.teamId, JSON.stringify(request)))
    ensureCurrent(epoch)
    if (request.action !== 'list' && typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(channelName)
      channel.postMessage(request.id)
      channel.close()
    }
    return rows
  }

  function command(request: LedgerCommand<T>) {
    const run = pending.then(() => transact(request))
    pending = run.then(() => undefined, () => undefined)
    return run
  }

  return {
    conflicts: () => cloud?.conflicts() ?? [],
    async resolve(conflict: SyncConflict<T>, merge: boolean) {
      if (!cloud) throw Error('仅云端会话可处理同步冲突')
      const run = pending.then(() => cloud.resolve(conflict, merge))
      pending = run.catch(() => {})
      await run
      if (typeof BroadcastChannel !== 'undefined') {
        const channel = new BroadcastChannel(channelName)
        channel.postMessage(conflict.local.id)
        channel.close()
      }
    },
    offline: () => cloud?.offline() ?? false,
    syncError: () => cloud?.syncError() ?? '',
    list: async () => (await command({ action: 'list' })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    async save(next: T, token?: string): Promise<T> {
      const snapshot = { ...next }
      delete snapshot.lease
      const request = { action: 'save' as const, id: next.id, revision: next.revision, snapshot, token }
      await command(request)
      return { ...request.snapshot, revision: next.revision + 1 }
    },
    async acquire(session: T) {
      const token = crypto.randomUUID()
      await command({ action: 'acquire', id: session.id, revision: session.revision, owner, token, base: session })
      return token
    },
    async confirmExecution(session: T, token: string) {
      await pending
      ensureCurrent(epoch)
      await cloud?.confirmExecution(session, token)
    },
    async renew(id: string, token: string) {
      await command({ action: 'renew', id, token })
    },
    async release(id: string, token: string) {
      await command({ action: 'release', id, token })
    },
    subscribe(refresh: () => void) {
      const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : undefined
      if (channel) channel.onmessage = refresh
      const sb = cloud && getSupabase()
      const changes = sb?.channel('collab:' + scope.teamId + ':' + crypto.randomUUID())
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'collab_sessions', filter: 'team_id=eq.' + scope.teamId,
        }, refresh).subscribe()
      window.addEventListener('online', refresh)
      const retry = window.setInterval(() => {
        if (cloud?.offline() || cloud?.conflicts().length || !channel) refresh()
      }, 15000)
      return () => {
        channel?.close()
        if (sb && changes) void sb.removeChannel(changes)
        window.removeEventListener('online', refresh)
        window.clearInterval(retry)
      }
    },
  }
}
