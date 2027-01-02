'use client'

import { useSyncExternalStore } from 'react'
import { t } from './i18n'

export type PageArchetype = 'studio' | 'island'
export type PageArchetypeOverride = 'inherit' | PageArchetype
export type ArchetypeModuleId = 'collab' | 'pool' | 'requirement' | 'workflows' | 'projects' | 'squads' | 'members' | 'staffing' | 'bots' | 'myWork'

export const ARCHETYPE_GLOBAL_KEY = 'railmark.page-archetype.v1'
export const ARCHETYPE_OVERRIDES_KEY = 'railmark.page-archetype-overrides.v1'

const optionsChanged = 'railmark:appearance-options'
const EMPTY_OVERRIDES: Partial<Record<ArchetypeModuleId, PageArchetypeOverride>> = {}

const VALID_MODULES: readonly ArchetypeModuleId[] = [
  'collab', 'pool', 'requirement', 'workflows', 'projects', 'squads', 'members', 'staffing', 'bots', 'myWork',
]

export interface ArchetypeModuleInfo {
  readonly id: ArchetypeModuleId
  readonly label: string
  readonly description: string
}

export const ARCHETYPE_MODULES: readonly ArchetypeModuleInfo[] = [
  { id: 'collab', get label() { return t('协作空间') }, get description() { return t('多角色接力与交付文档') } },
  { id: 'pool', get label() { return t('需求池') }, get description() { return t('浏览与筛选待办需求') } },
  { id: 'requirement', get label() { return t('需求详情') }, get description() { return t('需求正文、交接与讨论') } },
  { id: 'workflows', get label() { return t('编排流') }, get description() { return t('管理交付流程与节点') } },
  { id: 'projects', get label() { return t('本地项目') }, get description() { return t('仓库目录、分支与健康状态') } },
  { id: 'squads', get label() { return t('小团队') }, get description() { return t('职责分工与协作配置') } },
  { id: 'members', get label() { return t('成员名册') }, get description() { return t('团队成员与可用席位') } },
  { id: 'staffing', get label() { return t('人员与版本') }, get description() { return t('按版本核对人员排期') } },
  { id: 'bots', get label() { return t('Bot 机器') }, get description() { return t('自动化角色与执行引擎') } },
  { id: 'myWork', get label() { return t('我的工作') }, get description() { return t('待办事项与个人收件箱') } },
]

function isArchetype(value: unknown): value is PageArchetype {
  return value === 'studio' || value === 'island'
}

function subscribe(listener: () => void) {
  function onStorage({ key }: StorageEvent) {
    if (key === null || key === ARCHETYPE_GLOBAL_KEY || key === ARCHETYPE_OVERRIDES_KEY) listener()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(optionsChanged, listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(optionsChanged, listener)
  }
}

function readRaw(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}

function readGlobal(): PageArchetype {
  const value = readRaw(ARCHETYPE_GLOBAL_KEY)
  return isArchetype(value) ? value : 'island'
}

let cachedOverridesRaw: string | null | undefined
let cachedOverrides: Partial<Record<ArchetypeModuleId, PageArchetypeOverride>> = EMPTY_OVERRIDES

function readOverrides(): Partial<Record<ArchetypeModuleId, PageArchetypeOverride>> {
  const raw = readRaw(ARCHETYPE_OVERRIDES_KEY)
  if (raw === cachedOverridesRaw) return cachedOverrides
  cachedOverridesRaw = raw
  if (!raw) {
    cachedOverrides = EMPTY_OVERRIDES
    return cachedOverrides
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      cachedOverrides = EMPTY_OVERRIDES
      return cachedOverrides
    }
    const next: Partial<Record<ArchetypeModuleId, PageArchetypeOverride>> = {}
    let count = 0
    for (const id of VALID_MODULES) {
      const value = parsed[id]
      if (isArchetype(value)) {
        next[id] = value
        count++
      }
    }
    cachedOverrides = count > 0 ? next : EMPTY_OVERRIDES
  } catch {
    cachedOverrides = EMPTY_OVERRIDES
  }
  return cachedOverrides
}

function emitChange() {
  window.dispatchEvent(new Event(optionsChanged))
}

export function useGlobalArchetype(): PageArchetype {
  return useSyncExternalStore(subscribe, readGlobal, () => 'island' as const)
}

export function useArchetypeOverrides(): Partial<Record<ArchetypeModuleId, PageArchetypeOverride>> {
  return useSyncExternalStore(subscribe, readOverrides, () => EMPTY_OVERRIDES)
}

export function usePageArchetype(moduleId: ArchetypeModuleId): PageArchetype {
  const globalArchetype = useGlobalArchetype()
  const overrides = useArchetypeOverrides()
  const override = overrides[moduleId]
  return isArchetype(override) ? override : globalArchetype
}

export function setGlobalArchetype(next: PageArchetype): void {
  window.localStorage.setItem(ARCHETYPE_GLOBAL_KEY, next)
  emitChange()
}

export function setModuleArchetypeOverride(moduleId: ArchetypeModuleId, next: PageArchetypeOverride): void {
  const current = { ...readOverrides() }
  if (next === 'inherit') {
    delete current[moduleId]
  } else {
    current[moduleId] = next
  }
  const serialized = Object.keys(current).length > 0 ? JSON.stringify(current) : ''
  if (serialized) {
    window.localStorage.setItem(ARCHETYPE_OVERRIDES_KEY, serialized)
  } else {
    window.localStorage.removeItem(ARCHETYPE_OVERRIDES_KEY)
  }
  cachedOverridesRaw = undefined
  emitChange()
}

export function resetArchetypeOverrides(): void {
  window.localStorage.removeItem(ARCHETYPE_OVERRIDES_KEY)
  cachedOverridesRaw = undefined
  emitChange()
}
