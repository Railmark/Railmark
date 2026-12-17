import { expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Desk } from '../../lib/mygo'
import { DesktopProfiles } from '../../components/workspace/shell/desktop-profiles'
import { initialLocalTeam, loadLocalTeamSnapshot } from '../../lib/cloud/local-team-store'
import { profileKey } from '../../lib/cloud/desktop-profile'

vi.mock('../../lib/cloud/runtime', () => ({ isDesktopRuntime: () => true }))
it('asks before opening an unrecognized profile and never falls back to reused browser numbers', async () => {
  localStorage.setItem('railmark.teams.v1', '{broken')
  const snap = initialLocalTeam()
  snap.teams[0].spaceKey = crypto.randomUUID()
  const profile = crypto.randomUUID()
  vi.spyOn(Desk, 'profiles').mockResolvedValue(JSON.stringify({
    choices: [{ profile, names: '支付研发', created: '2026-12-17' }], legacy: true,
  }))
  const start = vi.spyOn(Desk, 'startProfile').mockResolvedValue(JSON.stringify({ ...snap, profile, revision: 1 }))
  await render(<DesktopProfiles><p>已进入</p></DesktopProfiles>)
  const button = (name: RegExp) => page.getByRole('button', { name })
  await expect.element(button(/支付研发/)).toBeVisible()
  await expect.element(button(/新建空白资料/)).toBeVisible()
  await expect.element(button(/恢复旧版/)).toBeVisible()
  expect(start).not.toHaveBeenCalled()
  await button(/支付研发/).click()
  await expect.element(page.getByText('已进入')).toBeVisible()
  expect(start).toHaveBeenCalledWith('open', profile)
  expect(localStorage.getItem(profileKey)).toBe(profile)
  localStorage.clear()
  expect(loadLocalTeamSnapshot().teams[0].spaceKey).toBe(snap.teams[0].spaceKey)
})

it('rejects a desktop read that arrives after the team changes', async () => {
  const { useTeamStore } = await import('../../lib/cloud/team-store')
  const { desktopRead } = await import('../../lib/planning/desktop')
  const { GitOps } = await import('../../lib/mygo-git')
  const old = useTeamStore.getState()
  const pending = Promise.withResolvers<string>()
  const read = vi.spyOn(Desk, 'readPlanning').mockReturnValueOnce(pending.promise)
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  vi.spyOn(GitOps, 'configureGit').mockResolvedValue()
  const result = desktopRead()
  await vi.waitFor(() => expect(read).toHaveBeenCalled())
  useTeamStore.setState({ activeTeamId: 108 })
  pending.resolve('{"planning":{"profiles":{"115":{"displayName":"旧成员"}}}}')
  await expect(result).rejects.toThrow(/切换/)
  expect(useTeamStore.getState().actors).toEqual(old.actors)
  useTeamStore.setState(old)
})
