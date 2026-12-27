import { afterEach, expect, it, vi } from 'vitest'
import { desktopProfile, startProfile } from '@/lib/cloud/desktop-profile'
import { Desk } from '@/lib/mygo'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('never replaces a reopened desktop profile with a timed-out response', async () => {
  vi.useFakeTimers()
  const setItem = vi.fn()
  vi.stubGlobal('window', { localStorage: { setItem } })
  const old = Promise.withResolvers<string>()
  const snapshot = (revision: number) => JSON.stringify({ profile: 'local', revision, teams: [{ id: 1, spaceKey: 'space' }] })
  vi.spyOn(Desk, 'startProfile').mockReturnValueOnce(old.promise).mockResolvedValueOnce(snapshot(2))
  const timeout = expect(startProfile('open', 'local')).rejects.toThrow(/超时|too long/)
  await vi.advanceTimersByTimeAsync(15_000)
  await timeout
  await startProfile('open', 'local')
  old.resolve(snapshot(1))
  await vi.advanceTimersByTimeAsync(1)
  expect(desktopProfile()?.revision).toBe(2)
  expect(setItem).toHaveBeenCalledTimes(1)
})
