'use client'

import { t, appLocale } from './i18n'
import { create } from 'zustand'
import { requirementDirectionLabel } from './constants'
import type { Requirement } from './mygo'
import { topLevelRequirements } from './workspace-data'

export const UNASSIGNED_DIRECTION = '__unassigned__'
import { scopeKey } from './cloud/scope'
const storageKey = () => 'railmark.business-lines.v2:' + scopeKey()

export type BusinessLineToneId =
  | 'indigo'
  | 'cyan'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet'
  | 'blue'
  | 'teal'

export interface BusinessLineTone {
  id: BusinessLineToneId
  label: string
  dot: string
  bg: string
  fg: string
  border: string
}

export const BUSINESS_LINE_TONES: Record<BusinessLineToneId, BusinessLineTone> = {
  indigo: {
    id: 'indigo',
    get label() { return t('靛紫') },
    dot: 'light-dark(oklch(54% 0.16 274), oklch(72% 0.16 274))',
    bg: 'light-dark(oklch(54% 0.16 274 / 0.10), oklch(70% 0.16 274 / 0.16))',
    fg: 'light-dark(oklch(44% 0.15 274), oklch(84% 0.11 274))',
    border: 'light-dark(oklch(54% 0.16 274 / 0.24), oklch(72% 0.16 274 / 0.28))',
  },
  cyan: {
    id: 'cyan',
    get label() { return t('湖蓝') },
    dot: 'light-dark(oklch(58% 0.14 215), oklch(74% 0.14 215))',
    bg: 'light-dark(oklch(58% 0.14 215 / 0.10), oklch(72% 0.14 215 / 0.16))',
    fg: 'light-dark(oklch(43% 0.13 215), oklch(85% 0.10 215))',
    border: 'light-dark(oklch(58% 0.14 215 / 0.24), oklch(74% 0.14 215 / 0.28))',
  },
  emerald: {
    id: 'emerald',
    get label() { return t('翠绿') },
    dot: 'light-dark(oklch(58% 0.15 156), oklch(72% 0.15 156))',
    bg: 'light-dark(oklch(58% 0.15 156 / 0.10), oklch(72% 0.15 156 / 0.16))',
    fg: 'light-dark(oklch(42% 0.13 156), oklch(84% 0.11 156))',
    border: 'light-dark(oklch(58% 0.15 156 / 0.24), oklch(72% 0.15 156 / 0.28))',
  },
  amber: {
    id: 'amber',
    get label() { return t('琥珀') },
    dot: 'light-dark(oklch(68% 0.16 70), oklch(77% 0.15 72))',
    bg: 'light-dark(oklch(72% 0.15 72 / 0.14), oklch(76% 0.15 72 / 0.16))',
    fg: 'light-dark(oklch(46% 0.13 65), oklch(86% 0.11 74))',
    border: 'light-dark(oklch(70% 0.15 70 / 0.28), oklch(77% 0.15 72 / 0.30))',
  },
  rose: {
    id: 'rose',
    get label() { return t('珊瑚') },
    dot: 'light-dark(oklch(60% 0.18 16), oklch(72% 0.17 16))',
    bg: 'light-dark(oklch(60% 0.18 16 / 0.10), oklch(72% 0.17 16 / 0.16))',
    fg: 'light-dark(oklch(46% 0.16 16), oklch(84% 0.12 16))',
    border: 'light-dark(oklch(60% 0.18 16 / 0.24), oklch(72% 0.17 16 / 0.28))',
  },
  violet: {
    id: 'violet',
    get label() { return t('堇紫') },
    dot: 'light-dark(oklch(56% 0.17 302), oklch(74% 0.16 302))',
    bg: 'light-dark(oklch(56% 0.17 302 / 0.10), oklch(74% 0.16 302 / 0.16))',
    fg: 'light-dark(oklch(44% 0.15 302), oklch(85% 0.11 302))',
    border: 'light-dark(oklch(56% 0.17 302 / 0.24), oklch(74% 0.16 302 / 0.28))',
  },
  blue: {
    id: 'blue',
    get label() { return t('晴蓝') },
    dot: 'light-dark(oklch(57% 0.16 250), oklch(73% 0.15 250))',
    bg: 'light-dark(oklch(57% 0.16 250 / 0.10), oklch(73% 0.15 250 / 0.16))',
    fg: 'light-dark(oklch(44% 0.14 250), oklch(85% 0.11 250))',
    border: 'light-dark(oklch(57% 0.16 250 / 0.24), oklch(73% 0.15 250 / 0.28))',
  },
  teal: {
    id: 'teal',
    get label() { return t('青碧') },
    dot: 'light-dark(oklch(58% 0.13 185), oklch(73% 0.13 185))',
    bg: 'light-dark(oklch(58% 0.13 185 / 0.10), oklch(73% 0.13 185 / 0.16))',
    fg: 'light-dark(oklch(42% 0.12 185), oklch(84% 0.10 185))',
    border: 'light-dark(oklch(58% 0.13 185 / 0.24), oklch(73% 0.13 185 / 0.28))',
  },
}

export const BUSINESS_LINE_TONE_LIST = Object.values(BUSINESS_LINE_TONES)
const TONE_KEYS = Object.keys(BUSINESS_LINE_TONES) as BusinessLineToneId[]

export interface BusinessLineCatalogItem {
  id?: number
  archivedAt?: string
  ownerId?: number
  name: string
  tone?: BusinessLineToneId
  description?: string
  pinned?: boolean
}

export interface BusinessLineSummary extends BusinessLineCatalogItem {
  name: string
  tone: BusinessLineToneId
  description: string
  pinned: boolean
  total: number
  open: number
  done: number
  versionIds: number[]
  projectIds: number[]
}

export function normalizeDirectionName(raw?: string): string {
  return raw ? requirementDirectionLabel(raw.trim()) : ''
}

export function hashDirectionTone(name: string): BusinessLineToneId {
  const clean = normalizeDirectionName(name)
  if (!clean) return 'indigo'
  let hash = 2166136261
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return TONE_KEYS[Math.abs(hash) % TONE_KEYS.length]
}

export function readStoredCatalog(): BusinessLineCatalogItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(storageKey())
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is BusinessLineCatalogItem =>
        Boolean(item && typeof item === 'object' && typeof (item as BusinessLineCatalogItem).name === 'string'))
      .map(item => ({
        id: item.id, name: normalizeDirectionName(item.name),
        tone: item.tone && item.tone in BUSINESS_LINE_TONES ? item.tone : undefined,
        description: typeof item.description === 'string' ? item.description.trim() : '',
        pinned: Boolean(item.pinned),
      }))
      .filter(item => item.name.length > 0)
  } catch {
    return []
  }
}

function writeStoredCatalog(catalog: BusinessLineCatalogItem[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(storageKey(), JSON.stringify(catalog))
  } catch {
    // Ignore storage quota errors in restricted webviews.
  }
}

interface BusinessLineStore {
  catalog: BusinessLineCatalogItem[]
  hydrate: () => void
  upsertLine: (input: { name: string, previousName?: string, tone?: BusinessLineToneId, description?: string, pinned?: boolean }) => void
  removeLine: (name: string) => void
  getTone: (name: string) => BusinessLineToneId
}

export const useBusinessLines = create<BusinessLineStore>((set, get) => ({
  catalog: [],
  hydrate() {
    set({ catalog: readStoredCatalog() })
  },
  upsertLine({ name, previousName, tone, description, pinned }) {
    const clean = normalizeDirectionName(name)
    if (!clean) return
    const prevClean = previousName ? normalizeDirectionName(previousName) : ''
    set(state => {
      const targetKey = prevClean || clean
      const existing = state.catalog.find(item => item.name === targetKey) ?? state.catalog.find(item => item.name === clean)
      const nextItem: BusinessLineCatalogItem = {
        ...existing, name: clean,
        tone: tone ?? existing?.tone ?? hashDirectionTone(clean),
        description: description !== undefined ? description.trim() : (existing?.description ?? ''),
        pinned: pinned !== undefined ? pinned : (existing?.pinned ?? false),
      }
      const next = state.catalog.filter(item => item.name !== targetKey && item.name !== clean)
      next.push(nextItem)
      writeStoredCatalog(next)
      return { catalog: next }
    })
  },
  removeLine(name) {
    const clean = normalizeDirectionName(name)
    set(state => {
      const next = state.catalog.filter(item => item.name !== clean)
      writeStoredCatalog(next)
      return { catalog: next }
    })
  },
  getTone(name) {
    const clean = normalizeDirectionName(name)
    const entry = get().catalog.find(item => item.name === clean)
    return entry?.tone ?? hashDirectionTone(clean)
  },
}))

export function deriveBusinessLines(
  requirements: Requirement[],
  catalog: BusinessLineCatalogItem[],
): { lines: BusinessLineSummary[], unassignedCount: number } {
  const catalogByName = new Map(catalog.map(item => [item.name, item]))
  const buckets = new Map<string, {
    total: number
    open: number
    done: number
    versionIds: Set<number>
    projectIds: Set<number>
  }>()
  let unassignedCount = 0

  for (const item of catalog) {
    if (!buckets.has(item.name)) {
      buckets.set(item.name, { total: 0, open: 0, done: 0, versionIds: new Set(), projectIds: new Set() })
    }
  }

  for (const req of topLevelRequirements(requirements)) {
    const clean = normalizeDirectionName(req.direction)
    if (!clean) {
      unassignedCount++
      continue
    }
    let entry = buckets.get(clean)
    if (!entry) {
      entry = { total: 0, open: 0, done: 0, versionIds: new Set(), projectIds: new Set() }
      buckets.set(clean, entry)
    }
    entry.total++
    if (req.state === 'done') entry.done++
    else if (req.state !== 'canceled') entry.open++
    if (req.versionId > 0) entry.versionIds.add(req.versionId)
    for (const delivery of req.projects) entry.projectIds.add(delivery.projectId)
  }

  const lines: BusinessLineSummary[] = [...buckets.entries()]
    .map(([name, stats]) => {
      const meta = catalogByName.get(name)
      return {
        ...meta, name,
        tone: meta?.tone ?? hashDirectionTone(name),
        description: meta?.description ?? '',
        pinned: Boolean(meta?.pinned),
        total: stats.total,
        open: stats.open,
        done: stats.done,
        versionIds: [...stats.versionIds],
        projectIds: [...stats.projectIds],
      }
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.open - a.open || b.total - a.total || a.name.localeCompare(b.name, appLocale))

  return { lines, unassignedCount }
}

export function directionsByVersion(requirements: Requirement[]): Map<number, Array<{ name: string, count: number }>> {
  const map = new Map<number, Map<string, number>>()
  for (const req of topLevelRequirements(requirements)) {
    const name = normalizeDirectionName(req.direction)
    if (!name || !req.versionId) continue
    let counts = map.get(req.versionId)
    if (!counts) {
      counts = new Map()
      map.set(req.versionId, counts)
    }
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const result = new Map<number, Array<{ name: string, count: number }>>()
  for (const [versionId, counts] of map) {
    result.set(
      versionId,
      [...counts.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, appLocale)),
    )
  }
  return result
}
