import { t } from '../i18n'
import { startupRead } from '../startup-read'
import type { LocalTeamSnapshot } from './local-team-store'
import type { Profiles } from '../planning/roster'

const desk = async () => (await import('../mygo')).Desk

export const profileKey = 'railmark.desktop.profile.v1'
export const legacyRosterKey = 'railmark.teams.v1'
export interface ProfileList {
  choices: { profile: string, names: string, created: string, recoverable?: boolean }[]
  legacy: boolean
  damaged?: boolean
  running: string
}

let snapshot: LocalTeamSnapshot | undefined
const profileListeners = new Set<() => void>()
export function onProfileChange(listener:()=>void){profileListeners.add(listener)}
export function desktopProfile() {
  return snapshot
}

export async function startProfile(action: 'create' | 'recover' | 'repair' | 'open', input: string) {
  const open = async () => (await desk()).startProfile(action, input)
  const raw = action === 'open' ? await startupRead(open) : await open()
  const saved = JSON.parse(raw) as LocalTeamSnapshot
  if (!saved.profile || !saved.teams.every(t => t.spaceKey)) throw new Error(t('本地资料缺少工作区身份'))
  try { window.localStorage.setItem(profileKey, saved.profile) } catch (e) {
    console.warn(t('无法保存桌面资料选择，下次启动时请重新选择'), e)
  }
  const changed=snapshot?.profile!==saved.profile || snapshot?.teams.find(t=>t.id===1)?.spaceKey!==saved.teams.find(t=>t.id===1)?.spaceKey
  snapshot = saved
  if(changed)for(const listener of profileListeners)listener()
}

// Publish a new roster only after SQLite acknowledges the same revision.
// Profiles for human members are applied separately by the planning transaction.
export async function commitLocal(snap: LocalTeamSnapshot) {
  if (!snapshot) return snap
  if (snap.profile !== snapshot.profile || snap.revision !== snapshot.revision) throw new Error(t('本地名册已变化，请刷新'))
  const previous = snapshot
  const saved = JSON.parse(await (await desk()).saveProfile(JSON.stringify(snap))) as LocalTeamSnapshot
  if (previous !== snapshot || saved.profile !== snap.profile || saved.revision !== snap.revision! + 1)
    throw new Error(t('本地名册已变化，请刷新'))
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


export function profileHint(key: string) {
  try { return localStorage.getItem(key) } catch (e) {
    console.warn(t('无法读取本地资料选择'), e)
    return null
  }
}

let selecting = Promise.resolve()
export function rememberSpace(id: number) {
  const next = selecting.then(() => {
    if (!snapshot) throw Error(t('请先选择本地资料'))
    return commitLocal({ ...snapshot, activeTeamId: id })
  })
  selecting = next.then(() => {}, () => {})
  return next
}

const overrides = new Map<string, Profiles>()
export function rememberProfiles(id: number, profiles: Profiles) {
  const key = snapshot?.teams.find(t => t.id === id)?.spaceKey
  if (key) overrides.set(key, structuredClone(profiles))
}

export function visibleRoster(snap: LocalTeamSnapshot, id: number) {
  const key = snap.teams.find(t => t.id === id)?.spaceKey
  const profiles = key && overrides.get(key)
  if (!profiles) return snap
  const keep = (actor: number) => profiles[actor]?.enabled !== false
  return {
    ...snap,
    actors: snap.actors.map(a => a.teamId === id ? { ...a, ...profiles[a.id] } : a),
    squads: snap.squads.map(s => s.teamId === id ? { ...s, actorIds: s.actorIds.filter(keep) } : s),
    invites: snap.invites.filter(i => i.teamId !== id || keep(i.targetActorId ?? 0)),
  }
}
