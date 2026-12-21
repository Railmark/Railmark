import { t, appLocale } from './i18n'
import type { Version } from './mygo'

export const versionSortModes = [
  { value: 'custom', get label() { return t('自定义顺序') } },
  { value: 'created', get label() { return t('创建时间（新的在前）') } },
  { value: 'name', get label() { return t('名称（A–Z）') } },
] as const

export type VersionSortMode = (typeof versionSortModes)[number]['value']

export type VersionPlacement = { id: number, state: string }

export const versionStates = [
  { id: 'open', get label() { return t('进行中') } },
  { id: 'released', get label() { return t('已发布') } },
] as const

export function isVersionSortMode(value: string): value is VersionSortMode {
  return versionSortModes.some(mode => mode.value === value)
}

export function dashboardVersions(versions: Version[], mode: VersionSortMode = 'custom'): Version[] {
  return versions.slice().sort((a, b) => compareSidebarVersions(a, b, mode))
}

export function sidebarVersions(versions: Version[], mode: VersionSortMode): Version[] {
  return versions.slice().sort((a, b) => compareSidebarVersions(a, b, mode))
}

export function versionsInState(versions: Version[], state: string, mode: VersionSortMode): Version[] {
  return sidebarVersions(versions.filter(version => version.state === state), mode)
}

function compareSidebarVersions(a: Version, b: Version, mode: VersionSortMode): number {
  if (a.state !== b.state) return a.state.localeCompare(b.state)
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  if (mode === 'created') return b.id - a.id
  if (mode === 'name') return a.name.localeCompare(b.name, appLocale, { numeric: true, sensitivity: 'base' })
  return a.sortOrder - b.sortOrder || b.id - a.id
}

export function placementsFrom(versions: Version[]): VersionPlacement[] {
  return versions.map(version => ({ id: version.id, state: version.state }))
}

export function moveVersions(versions: Version[], movedIds: number[], nextState: string, target?: {
  id: number, position: 'before' | 'after',
}): Version[] {
  const moved = versions.filter(version => movedIds.includes(version.id)).map(version => ({
    ...version, state: nextState,
  }))
  if (!moved.length) return versions
  const remaining = versions.filter(version => !movedIds.includes(version.id))
  const targetGroup = sidebarVersions(remaining.filter(version => version.state === nextState), 'custom')
  const others = remaining.filter(version => version.state !== nextState)
  const nextGroup = [
    ...insertPinned(targetGroup.filter(version => version.pinned), moved.filter(version => version.pinned), target, targetGroup),
    ...insertPinned(targetGroup.filter(version => !version.pinned), moved.filter(version => !version.pinned), target, targetGroup),
  ]
  const open = nextState === 'open' ? nextGroup : sidebarVersions(others.filter(version => version.state === 'open'), 'custom')
  const released = nextState === 'released' ? nextGroup : sidebarVersions(others.filter(version => version.state === 'released'), 'custom')
  return [...open, ...released]
}

function insertPinned(list: Version[], items: Version[], target: { id: number, position: 'before' | 'after' } | undefined, group: Version[]): Version[] {
  if (!items.length) return list
  if (target && list.some(version => version.id === target.id)) {
    const index = list.findIndex(version => version.id === target.id) + (target.position === 'after' ? 1 : 0)
    return [...list.slice(0, index), ...items, ...list.slice(index)]
  }
  if (target && group.some(version => version.id === target.id)) {
    return items[0]?.pinned ? [...list, ...items] : [...items, ...list]
  }
  return [...list, ...items]
}

export function moveVersionToState(versions: Version[], id: number, nextState: string): Version[] {
  const group = versionsInState(versions.filter(version => version.id !== id), nextState, 'custom')
  const first = group[0]
  return moveVersions(versions, [id], nextState, first ? { id: first.id, position: 'before' } : undefined)
}

