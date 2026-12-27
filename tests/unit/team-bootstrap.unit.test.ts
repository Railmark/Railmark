import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { membershipRemoved, useTeamStore } from '@/lib/cloud/team-store'
import type { CloudUser, Team } from '@/lib/cloud/types'

const cloud = vi.hoisted(() => ({
  getUser: vi.fn(),
  onAuthStateChange: vi.fn(),
  loadCloudTeams: vi.fn(),
  loadCloudTeamDetails: vi.fn(),
}))
vi.mock('@/lib/cloud/supabase-client', () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => ({ auth: cloud }),
  mapAuthUser: (user: CloudUser | null) => user,
}))
vi.mock('@/lib/cloud/team-repository', () => cloud)

const account = (id: string) => ({ id, name: id, email: id + '@example.test' })
const signedIn = (id: string) => ({ data: { user: account(id) }, error: null })
const absent = { data: { user: null }, error: { name: 'AuthSessionMissingError', message: 'No session' } }
const team = (id: number): Team => ({ id, name: 'Team ' + id, role: 'owner', source: 'cloud', issuePrefix: 'RM' })
const details = { actors: [], squads: [], invites: [], workflows: [] }
const state = useTeamStore.getState
const bootstrap = () => state().bootstrap()
let authChanged: (event: string, session: { user: CloudUser } | null) => void
cloud.onAuthStateChange.mockImplementation(listener => { authChanged = listener })

beforeEach(() => {
  useTeamStore.setState(useTeamStore.getInitialState())
  cloud.getUser.mockReset().mockResolvedValue(signedIn('A'))
  cloud.loadCloudTeams.mockReset().mockResolvedValue([team(10), team(11)])
  cloud.loadCloudTeamDetails.mockReset().mockResolvedValue(details)
})
afterEach(() => { vi.useRealTimers() })

it('does not reinsert a revoked inactive team from an older roster read, but allows rejoining', async () => {
  const a = { ...team(10), membershipId: 201 }
  const b = { ...team(11), membershipId: 202 }
  cloud.loadCloudTeams.mockResolvedValue([a, b])
  await bootstrap()
  const stale = Promise.withResolvers<typeof details>()
  cloud.loadCloudTeamDetails.mockReturnValueOnce(stale.promise)
  const refreshing = bootstrap()
  await vi.waitFor(() => expect(cloud.loadCloudTeamDetails).toHaveBeenCalledTimes(2))
  await membershipRemoved(202)
  stale.resolve(details)
  await refreshing
  expect(state().teams).toEqual([a])
  expect(state().activeTeamId).toBe(10)
  const rejoined = { ...b, membershipId: 203 }
  cloud.loadCloudTeams.mockResolvedValue([a, rejoined])
  await bootstrap()
  expect(state().teams).toEqual([a, rejoined])
})

it('clears the revoked team before refreshing, even with a stale request in flight', async () => {
  const a = { ...team(10), membershipId: 101 }
  const b = { ...team(11), membershipId: 102 }
  cloud.loadCloudTeams.mockResolvedValueOnce([a, b])
  await bootstrap()
  await membershipRemoved(999)
  expect(state().teams).toEqual([a, b])
  const stale = Promise.withResolvers<Team[]>()
  cloud.loadCloudTeams.mockReturnValueOnce(stale.promise).mockResolvedValueOnce([b])
  const refreshing = bootstrap()
  await vi.waitFor(() => expect(cloud.loadCloudTeams).toHaveBeenCalledTimes(2))
  const revoked = membershipRemoved(101)
  expect(state().initialized).toBe(false)
  expect(state().teams).toEqual([b])
  expect(state().activeTeamId).toBe(0)
  await revoked
  stale.resolve([a, b])
  await refreshing
  expect(state().activeTeamId).toBe(11)
  expect(state().teams).toEqual([b])
})

it('shares startup across remounts and same-account auth events, then honors an explicit refresh', async () => {
  const identity = Promise.withResolvers<ReturnType<typeof signedIn>>()
  cloud.getUser.mockReturnValueOnce(identity.promise)
  const first = bootstrap()
  authChanged('SIGNED_IN', signedIn('A').data)
  expect(bootstrap()).toBe(first)
  identity.resolve(signedIn('A'))
  await identity.promise
  authChanged('TOKEN_REFRESHED', signedIn('A').data)
  await first
  expect(state()).toMatchObject({ user: account('A'), initialized: true, activeTeamId: 10, error: '' })
  expect(cloud.getUser).toHaveBeenCalledTimes(1)
  expect(cloud.loadCloudTeams).toHaveBeenCalledTimes(1)
  expect(cloud.loadCloudTeamDetails).toHaveBeenCalledTimes(1)
  await bootstrap()
  expect(cloud.loadCloudTeamDetails).toHaveBeenCalledTimes(2)
})

it('keeps one deadline through auth and roster loading, permits retry and discards late details', async () => {
  vi.useFakeTimers()
  const old = Promise.withResolvers<typeof details>()
  cloud.loadCloudTeamDetails.mockReturnValueOnce(old.promise)
  const first = bootstrap()
  await vi.advanceTimersByTimeAsync(10_000)
  authChanged('SIGNED_IN', signedIn('A').data)
  expect(bootstrap()).toBe(first)
  await vi.advanceTimersByTimeAsync(5_000)
  await first
  expect(state()).toMatchObject({ initialized: false, busy: false, teams: [] })
  expect(state().error).toContain('超时')
  cloud.loadCloudTeams.mockResolvedValueOnce([team(20)])
  await bootstrap()
  old.resolve(details)
  await vi.advanceTimersByTimeAsync(0)
  expect(state()).toMatchObject({ initialized: true, activeTeamId: 20, error: '' })
  expect(vi.getTimerCount()).toBe(0)
})

it('ignores an identity lookup that arrives after the initial deadline', async () => {
  vi.useFakeTimers()
  const old = Promise.withResolvers<ReturnType<typeof signedIn>>()
  cloud.getUser.mockReturnValueOnce(old.promise)
  const first = bootstrap()
  await vi.advanceTimersByTimeAsync(15_000)
  await first
  old.resolve(signedIn('A'))
  await vi.advanceTimersByTimeAsync(0)
  expect(state().error).toContain('超时')
  expect(state().user).toBeNull()
  expect(cloud.loadCloudTeams).not.toHaveBeenCalled()
})

it('lets a different account and sign-out supersede earlier reads', async () => {
  const old = Promise.withResolvers<Team[]>()
  cloud.loadCloudTeams.mockReturnValueOnce(old.promise)
  const first = bootstrap()
  await Promise.resolve()
  expect(state().user?.id).toBe('A')
  cloud.getUser.mockResolvedValue(signedIn('B'))
  authChanged('SIGNED_IN', signedIn('B').data)
  await bootstrap()
  old.resolve([team(99)])
  await first
  expect(state()).toMatchObject({ initialized: true, user: account('B'), activeTeamId: 10 })
  const late = Promise.withResolvers<Team[]>()
  cloud.loadCloudTeams.mockReturnValueOnce(late.promise)
  const refresh = bootstrap()
  await Promise.resolve()
  authChanged('SIGNED_OUT', null)
  late.resolve([team(99)])
  await refresh
  expect(state()).toMatchObject({ initialized: true, user: null, teams: [{ source: 'local' }] })
})

it('does not interrupt a team selection or allow an old refresh to undo it', async () => {
  await bootstrap()
  const stale = Promise.withResolvers<Team[]>()
  cloud.loadCloudTeams.mockReturnValueOnce(stale.promise)
  const refresh = bootstrap()
  await Promise.resolve()
  const switching = state().selectTeam(11)
  authChanged('TOKEN_REFRESHED', signedIn('A').data)
  stale.resolve([team(10)])
  await Promise.all([switching, refresh])
  expect(state()).toMatchObject({ activeTeamId: 11, busy: false, initialized: true })
  expect(cloud.getUser).toHaveBeenCalledTimes(2)
})

it('bounds a background refresh that discovers an account change', async () => {
  vi.useFakeTimers()
  await bootstrap()
  cloud.getUser.mockResolvedValueOnce(signedIn('B'))
  cloud.loadCloudTeams.mockReturnValueOnce(new Promise(() => {}))
  const refresh = bootstrap()
  await vi.advanceTimersByTimeAsync(15_000)
  await refresh
  expect(state()).toMatchObject({ user: account('B'), initialized: false, teams: [] })
  expect(state().error).toMatch(/超时|too long/)
})

it('uses local data only for a missing session, preserving cloud data on transient auth failures', async () => {
  const offline = { data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'Offline' } }
  cloud.getUser.mockResolvedValueOnce(offline)
  await bootstrap()
  expect(state()).toMatchObject({ initialized: false, teams: [], error: 'Offline' })
  cloud.getUser.mockResolvedValueOnce(absent)
  await bootstrap()
  expect(state()).toMatchObject({ initialized: true, user: null, teams: [{ source: 'local' }] })
  await bootstrap()
  cloud.getUser.mockResolvedValueOnce(offline)
  await bootstrap()
  expect(state()).toMatchObject({ user: account('A'), activeTeamId: 10, error: 'Offline' })
  expect(state().teams[0].source).toBe('cloud')
})

it('rechecks an anonymous lookup if sign-in happened while it was pending', async () => {
  const old = Promise.withResolvers<typeof absent>()
  cloud.getUser.mockReturnValueOnce(old.promise)
  const first = bootstrap()
  authChanged('SIGNED_IN', signedIn('A').data)
  old.resolve(absent)
  await first
  expect(state()).toMatchObject({ initialized: true, user: account('A'), activeTeamId: 10 })
})
