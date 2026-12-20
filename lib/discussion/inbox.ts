import { t } from '../i18n'
import { create } from 'zustand'
import { generation, scopeKey } from '../cloud/scope'
import { getSupabase } from '../cloud/supabase-client'
import { useTeamStore } from '../cloud/team-store'
import { readableError } from '../utils'

export interface Notice {
  id: string
  requirementId: number
  authorId: number
  authorName: string
  excerpt: string
  createdAt: string
  readAt?: string
  mentioned: boolean
}
interface Inbox {
  items: Notice[]
  error: string
  target?: { requirementId: number; commentId?: string; revision?: number; questionId?: string }
}
export const useInbox = create<Inbox>(() => ({ items: [], error: '' }))
export const goToSource = (target: Inbox['target']) => useInbox.setState({ target })
export const DISCUSSION_CHANGED = 'railmark:discussion-refresh'
export const INBOX_CHANGED = 'railmark:inbox-refresh'

let request = 0
useTeamStore.subscribe((next, prev) => {
  if (scopeKey(next) !== scopeKey(prev) || next.user?.id !== prev.user?.id) {
    request++
    useInbox.setState({ items: [], target: undefined, error: '' })
  }
})

export function denied() {
  request++
  useInbox.setState({ items: [], target: undefined, error: t('讨论权限已变化，请重新核对团队。') })
  window.dispatchEvent(new Event('railmark:discussion-denied'))
  // Invalidate the old generation before a slow re-authentication can display cached titles.
  useTeamStore.setState({ initialized: false, teams: [], actors: [], squads: [], invites: [], workflows: [] })
  void useTeamStore.getState().bootstrap()
}

export async function refreshInbox(seen?: string[]) {
  const { activeTeamId: t, user, teams } = useTeamStore.getState()
  if (!user || !teams.some((team) => team.id === t && team.source === 'cloud')) return
  const n = ++request,
    token = generation()
  try {
    const { data, error } = await getSupabase().rpc('discussion_inbox', { t, account: user.id, seen: seen ?? null })
    if (token !== generation()) return
    if (error?.code === '42501') {
      denied()
      return
    }
    if (error) throw new Error(error.message)
    if (request === n) useInbox.setState({ items: data, error: '' })
    else if (seen) window.dispatchEvent(new Event(INBOX_CHANGED))
  } catch (e) {
    if (request === n) useInbox.setState({ items: [], error: readableError(e) })
  }
}
