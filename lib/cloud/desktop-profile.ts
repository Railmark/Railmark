import type { LocalTeamSnapshot } from './local-team-store'
const desk = async () => (await import('../mygo')).Desk

export const profileKey = 'railmark.desktop.profile.v1'
export const legacyRosterKey = 'railmark.teams.v1'
export interface ProfileList {
  choices: { profile: string, names: string, created: string }[]
  legacy: boolean
  running: string
}

let snapshot: LocalTeamSnapshot | undefined
export function desktopProfile() {
  return snapshot
}

export async function startProfile(action: 'create' | 'recover' | 'open', input: string) {
  const saved = JSON.parse(await (await desk()).startProfile(action, input)) as LocalTeamSnapshot
  if (!saved.profile || !saved.teams.every(t => t.spaceKey)) throw new Error('本地资料缺少工作区身份')
  window.localStorage.setItem(profileKey, saved.profile)
  snapshot = saved
}

// Publish a new roster only after SQLite acknowledges the same revision.
// Profiles for human members are applied separately by the planning transaction.
export async function commitLocal(snap: LocalTeamSnapshot) {
  if (!snapshot) return snap
  if (snap.profile !== snapshot.profile || snap.revision !== snapshot.revision) throw new Error('本地名册已变化，请刷新')
  const previous = snapshot
  const saved = JSON.parse(await (await desk()).saveProfile(JSON.stringify(snap))) as LocalTeamSnapshot
  if (previous !== snapshot || saved.profile !== snap.profile || saved.revision !== snap.revision! + 1)
    throw new Error('本地名册已变化，请刷新')
  snapshot = saved
  return saved
}

let selections = Promise.resolve()
export function openDesktopSpace(id: number, check: () => void) {
  const key = snapshot?.teams.find(t => t.id === id)?.spaceKey ?? ''
  const result = selections.then(async () => {
    check()
    await (await desk()).selectSpace(id, key)
    check()
  })
  selections = result.catch(() => {})
  return result.then(() => key)
}
