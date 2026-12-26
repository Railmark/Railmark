import type { Ref, RefObject } from 'react'
import type { TeamActor, TeamInvite, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import type { ListPane } from '../shared/list-detail-split'
import { isOpenTask } from './staffing-data'
import type { ActorWorkload } from './workload-utils'

export type MemberAccountFilter = 'all' | 'claimed' | 'unclaimed'

export interface MembersViewProps {
  pane: ListPane
  humans: TeamActor[]
  visibleHumans: TeamActor[]
  selected?: TeamActor
  reading: boolean
  squads: TeamSquad[]
  invites: TeamInvite[]
  loadByActor: Map<number, number>
  workloadsByActor: Map<number, ActorWorkload>
  filter: MemberAccountFilter
  claimedCount: number
  unclaimedCount: number
  query: string
  squadFilter: string
  squadOptions: { value: string; label: string }[]
  cloud: boolean
  isAdmin: boolean
  busy: boolean
  invitesOpen: boolean
  copiedKey?: string
  updatingRoleId?: number
  currentUserId?: string
  searchRef: RefObject<HTMLInputElement | null>
  headingRef: Ref<HTMLHeadingElement>
  onFilterChange: (f: MemberAccountFilter) => void
  onQueryChange: (q: string) => void
  onSquadFilterChange: (sq: string) => void
  onSelect: (id: number) => void
  onBack: () => void
  onClearFilters: () => void
  onToggleInvites: () => void
  onCopyInvite: (token: string, key: string) => void
  onRoleChange: (id: number, role: 'admin' | 'member') => void
  onExclusiveInvite: (id: number) => void
  onRemove: (trigger: HTMLElement, member: TeamActor) => void
}

const DOT_PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'] as const

export function directionDotColor(label: string, unassigned = false): string {
  if (unassigned || !label) return 'var(--muted)'
  let hash = 0
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) >>> 0
  return DOT_PALETTE[hash % DOT_PALETTE.length]
}

export function getMemberOpenRequirements(data: Workspace | null | undefined, actor: TeamActor): Requirement[] {
  if (!data?.requirements?.length) return []
  return data.requirements.filter(r =>
    isOpenTask(r) && !r.parentId && (r.assigneeActorId === actor.id || (!r.assigneeActorId && r.assignee === actor.displayName)),
  )
}

export interface MemberRequirementGroup {
  key: string
  label: string
  color: string
  items: Requirement[]
}

export function groupMemberRequirements(
  reqs: Requirement[],
  versions: Version[],
  mode: 'direction' | 'version',
): MemberRequirementGroup[] {
  const versionMap = new Map(versions.map(v => [v.id, v.name]))
  const buckets = new Map<string, MemberRequirementGroup>()
  const unassignedLabel = t('未归属业务线')
  const noVersionLabel = t('未入版')

  for (const req of reqs) {
    const isDir = mode === 'direction'
    const rawDir = req.direction?.trim() || ''
    const label = isDir ? (rawDir || unassignedLabel) : (versionMap.get(req.versionId) ?? noVersionLabel)
    const key = isDir ? `dir:${rawDir || '__none__'}` : `ver:${req.versionId || 0}`
    let group = buckets.get(key)
    if (!group) {
      const isEmpty = isDir ? !rawDir : !req.versionId
      group = { key, label, color: directionDotColor(label, isEmpty), items: [] }
      buckets.set(key, group)
    }
    group.items.push(req)
  }

  return [...buckets.values()].sort((a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, 'zh-CN'))
}

export function buildVersionSegments(workload?: ActorWorkload): { id: number; name: string; widthPct: number; color: string }[] {
  if (!workload || !workload.byVersion.length || workload.percent <= 0) return []
  const totalPct = workload.byVersion.reduce((sum, item) => sum + item.percent, 0)
  if (totalPct <= 0) return []
  const barFill = Math.min(100, workload.percent)
  return workload.byVersion.map((entry, idx) => ({
    id: entry.version.id,
    name: entry.version.name,
    widthPct: (entry.percent / totalPct) * barFill,
    color: workload.overloaded ? 'var(--danger)' : DOT_PALETTE[idx % DOT_PALETTE.length],
  }))
}
