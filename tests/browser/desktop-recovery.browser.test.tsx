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

it('retains departures, identity and squad removal across later roster edits', async () => {
  const { useTeamStore } = await import('../../lib/cloud/team-store')
  const { syncRoster } = await import('../../lib/planning/roster')
  const { startProfile } = await import('../../lib/cloud/desktop-profile')
  const snap = initialLocalTeam()
  snap.teams[0].spaceKey = crypto.randomUUID()
  const profile = crypto.randomUUID()
  vi.spyOn(Desk, 'startProfile').mockResolvedValue(JSON.stringify({ ...snap, profile, revision: 1 }))
  vi.spyOn(Desk, 'saveProfile').mockImplementation(async raw => {
    const data = JSON.parse(raw)
    return JSON.stringify({ ...data, revision: data.revision + 1 })
  })
  await startProfile('open', profile)
  await useTeamStore.getState().bootstrap()
  const member = snap.actors[0].id
  syncRoster({ [member]: { displayName: '旧成员', enabled: false } })
  await useTeamStore.getState().addPlaceholderMember('小陈')
  expect(useTeamStore.getState().actors.find(a => a.id === member)).toMatchObject({ displayName: '旧成员', enabled: false })
  expect(useTeamStore.getState().squads[0].actorIds).not.toContain(member)
})

it('serializes rapid selections against the latest saved revision with no storage quota', async () => {
  const { startProfile } = await import('../../lib/cloud/desktop-profile')
  const { useTeamStore } = await import('../../lib/cloud/team-store')
  const snap = initialLocalTeam()
  const profile = crypto.randomUUID()
  snap.teams[0].spaceKey = crypto.randomUUID()
  for (const id of [108, 201]) snap.teams.push({ ...snap.teams[0], id, name: String(id), spaceKey: crypto.randomUUID() })
  vi.spyOn(Desk, 'startProfile').mockResolvedValue(JSON.stringify({ ...snap, profile, revision: 1 }))
  const writes: number[] = []
  vi.spyOn(Desk, 'saveProfile').mockImplementation(async raw => {
    const data = JSON.parse(raw)
    if (data.revision !== writes.length + 1) throw Error('old revision')
    writes.push(data.activeTeamId)
    return JSON.stringify({ ...data, revision: data.revision + 1 })
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError') })
  await startProfile('open', profile)
  await useTeamStore.getState().bootstrap()
  const { selectTeam } = useTeamStore.getState()
  await Promise.all([selectTeam(108), selectTeam(201)])
  expect(writes.at(-1)).toBe(201)
  expect(useTeamStore.getState().activeTeamId).toBe(201)
})
