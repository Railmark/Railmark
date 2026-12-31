import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { useTeamStore } from '../cloud/team-store'
import { denied, refreshInbox } from '../discussion/inbox'
import { t } from '../i18n'
import { localInbox } from './local'
import type { InboxItem, ReviewEvent } from './types'

export interface InboxScope {
  scope: string
  actorId: number
  account?: string
  teamId: number
  epoch: number
}
export interface Receipts {
  events: ReviewEvent[]
  readIds: string[]
}

export function current(scope: InboxScope) {
  const state = useTeamStore.getState()
  return scope.epoch === generation() && scope.scope === scopeKey(state) &&
    (!scope.account || scope.account === state.user?.id)
}

export async function receipts(scope: InboxScope, events: ReviewEvent[], seen?: string[]): Promise<Receipts> {
  ensureCurrent(scope.epoch)
  if (!scope.account) return localInbox(scope.scope, scope.actorId, events, seen)
  const { data, error } = await getSupabase().rpc('personal_inbox', {
    t: scope.teamId, account: scope.account, seen: seen ?? null,
  })
  ensureCurrent(scope.epoch)
  if (error?.code === '42501' && !seen) denied()
  if (error) throw new Error(error.message)
  if (!Array.isArray(data?.events) || !Array.isArray(data?.readIds)) throw new Error(t('读取收件箱失败'))
  return data
}

// Each source acknowledges its own snapshot. Retrying must never include later arrivals.
export async function writeReadSnapshot(
  items: InboxItem[], writeOther: (ids: string[]) => Promise<boolean>,
  writeComments = refreshInbox, valid = () => true,
) {
  const comments = items.filter(item => item.target.kind === 'comment')
  const others = items.filter(item => item.target.kind !== 'comment')
  async function apply(rows: InboxItem[], comment: boolean) {
    const failed: string[] = []
    for (let i = 0; i < rows.length && valid(); i += 100) {
      const batch = rows.slice(i, i + 100)
      const ids = batch.map(item => item.target.kind === 'comment' ? item.target.commentId : item.id)
      const success = await (comment ? writeComments(ids) : writeOther(ids)).catch(() => false)
      if (!success) failed.push(...batch.map(item => item.id))
    }
    return failed
  }
  return (await Promise.all([apply(comments, true), apply(others, false)])).flat()
}
