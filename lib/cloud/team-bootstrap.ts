import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { t } from '../i18n'
import { startupRead } from '../startup-read'
import { readableError } from '../utils'
import { selectLocalTeam } from './local-team-store'
import { getSupabase, isSupabaseConfigured, mapAuthUser } from './supabase-client'
import { loadCloudTeamDetails, loadCloudTeams } from './team-repository'
import type { TeamStoreState } from './team-state'

type Attempt = {
  id: number
  userId?: string | null
  done?: Promise<void>
}

const cleared = { initialized: false, busy: false, teams: [], actors: [], squads: [], invites: [], workflows: [] }

export function createTeamBootstrap(
  set: (state: Partial<TeamStoreState>) => void,
  get: () => TeamStoreState,
  next: () => number,
  selected: (id: number) => boolean,
) {
  let listening = false
  let pending: Attempt | undefined
  const current = (attempt: Attempt) => pending === attempt && selected(attempt.id)

  function authChanged(event: AuthChangeEvent, session: Session | null) {
    if (event === 'INITIAL_SESSION') return
    const userId = session?.user.id
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
      if (!userId) return
      const { user, busy, initialized, error } = get()
      // Session recovery may announce the same user while getUser() is still verifying them.
      if (pending && current(pending)) {
        const expected = pending.userId ?? user?.id
        if (!expected || expected === userId) {
          pending.userId = userId
          return
        }
      } else if (userId === user?.id && (busy || (initialized && !error))) return
    }
    void start(event === 'SIGNED_OUT' ? null : userId)
  }

  async function read(attempt: Attempt): Promise<Partial<TeamStoreState> | undefined> {
    const sb = getSupabase()
    if (!listening) {
      sb.auth.onAuthStateChange(authChanged)
      listening = true
    }
    const expected = attempt.userId
    let result = await sb.auth.getUser()
    if (!current(attempt)) return
    // A different account may have signed in during the first, anonymous lookup.
    if (!expected && attempt.userId && result.data.user?.id !== attempt.userId &&
      (!result.error || result.error.name === 'AuthSessionMissingError')) {
      result = await sb.auth.getUser()
      if (!current(attempt)) return
    }
    const { data, error } = result
    if (error && error.name !== 'AuthSessionMissingError') throw new Error(error.message)
    const user = mapAuthUser(data.user)
    if (attempt.userId && user && user.id !== attempt.userId) throw new Error(t('请重新登录'))
    if (user?.id !== get().user?.id) set({ ...cleared, user })
    if (!user) return { ...selectLocalTeam(), user: null }
    attempt.userId = user.id
    const teams = await loadCloudTeams(user)
    if (!current(attempt)) return
    if (!teams.length) return { ...selectLocalTeam(), user }
    const team = teams.find(item => item.id === get().activeTeamId) ?? teams[0]
    const details = await loadCloudTeamDetails(team.id, team.role)
    return { initialized: true, user, teams, activeTeamId: team.id, ...details }
  }

  async function run(attempt: Attempt) {
    try {
      const cloudConfigured = isSupabaseConfigured()
      const switching = attempt.userId !== undefined && attempt.userId !== get().user?.id
      set({ cloudConfigured, error: '', ...(switching && { ...cleared, user: null }) })
      if (!cloudConfigured || attempt.userId === null) {
        set({ ...selectLocalTeam(), busy: false, user: null })
        return
      }
      const state = await startupRead(() => read(attempt))
      if (state && current(attempt)) set({ ...state, busy: false, error: '' })
    } catch (problem) {
      if (current(attempt)) set({ error: readableError(problem), busy: false })
    } finally {
      // Timed-out requests may settle after a retry, even in the same workspace.
      if (pending === attempt) pending = undefined
    }
  }

  function start(userId?: string | null) {
    const attempt: Attempt = { id: next(), userId }
    pending = attempt
    attempt.done = run(attempt)
    return attempt.done
  }

  return function bootstrap() {
    if (!get().initialized && pending?.done && current(pending)) return pending.done
    return start()
  }
}
