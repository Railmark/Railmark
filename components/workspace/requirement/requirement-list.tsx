'use client'

import { t } from '@/lib/i18n'
import { ChevronDown, Plus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { normalizeDirectionName } from '@/lib/business-lines'
import type { TeamSquad } from '@/lib/cloud/types'
import { useTeamStore } from '@/lib/cloud/team-store'
import { PRIORITIES, REQUIREMENT_STATES, priorityRank } from '@/lib/constants'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { OpenSource } from '@/lib/requirement-source'
import type { Requirement } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { CollapsePanel } from '@/components/ui/view-transition'
import { emptyCollapsedGroups, emptyOpenRows, useVersionLists, type VersionGroupBy } from '../version/version-list-state'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph } from '../shared/status'
import type { Selection } from './requirement-selection'
import { RequirementListRow } from './requirement-list-row'

interface ListProps {
  versionId: number
  requirements: Requirement[]
  subIssuesByParent: Map<number, Requirement[]>
  groupBy: VersionGroupBy
  selectedId: number
  selection?: Selection
  versionNames?: ReadonlyMap<number, string>
  expandMatches?: boolean
  checks: GitChecksByDirectory
  onCreate?: (direction?: string, squadId?: number) => void
  onOpenSource?: OpenSource
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
  onDirection?: (direction: string) => void
}

export function groupRequirements(items: Requirement[], groupBy: VersionGroupBy, squads: TeamSquad[]): Array<{ key: string, label: string, state?: string, direction?: string, isSquad?: boolean, squadId?: number, items: Requirement[] }> {
  if (groupBy === 'membership') {
    return [
      { key: 'pending', label: t('待排期'), items: items.filter(r => !r.versionId) },
      { key: 'assigned', label: t('已入版'), items: items.filter(r => r.versionId) },
    ].filter(g => g.items.length)
  }
  if (groupBy === 'state') {
    return REQUIREMENT_STATES
      .map(s => ({ key: s.id, label: s.label, state: s.id, items: items.filter(r => r.state === s.id) }))
      .filter(g => g.items.length > 0)
  }
  if (groupBy === 'priority') {
    const sorted = [...items].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority))
    return PRIORITIES
      .map(p => ({ key: p.id, label: p.label, items: sorted.filter(r => (r.priority || 'none') === p.id) }))
      .filter(g => g.items.length > 0)
  }
  if (groupBy === 'squad') {
    const bySquad = Map.groupBy(items, item => (item.squadId > 0 ? item.squadId : 0))
    const known = new Map(squads.map(s => [s.id, s]))
    return [...bySquad].map(([id, rows]) => {
      const squad = known.get(id)
      const label = squad ? `${squad.issuePrefix} · ${squad.name}` : id ? t('待核对小队 #{0}', id) : t('未归属小队')
      return { key: `sq-${id}`, label, isSquad: true, squadId: squad?.id ?? 0, items: rows }
    })
  }
  const map = Map.groupBy(items, item => normalizeDirectionName(item.direction))
  return [...map].map(([direction, groupItems]) => ({
    key: direction,
    label: direction || t('未设业务线'),
    direction,
    items: groupItems,
  }))
}

export function RequirementList({ versionId, requirements, subIssuesByParent, groupBy, selectedId, selection, versionNames, expandMatches, checks, onCreate, onOpen, onOpenSource, onProject, onGit, onDirection }: ListProps) {
  const openRows = useVersionLists(state => state.openRows[versionId] ?? emptyOpenRows)
  const setOpen = useVersionLists(state => state.setOpen)
  const collapsedGroups = useVersionLists(state => state.collapsedGroups[versionId] ?? emptyCollapsedGroups)
  const toggleGroup = useVersionLists(state => state.toggleGroup)
  const squads = useTeamStore(state => state.squads)
  const [initialExpanded] = useState(requirements[0]?.id)
  const preferred = selectedId || initialExpanded
  const defaultExpanded = requirements.find(item => item.id === preferred)?.id ?? requirements[0]?.id
  const groups = groupRequirements(requirements, groupBy, squads)
  const [limit, setLimit] = useState(50)
  const selectedIndex = selectedId ? groups.flatMap(group => group.items).findIndex(item => item.id === selectedId) : -1
  const visible = Math.max(limit, selectedIndex + 1)
  let remaining = visible
  const page = groups.flatMap(group => {
    if (!remaining) return []
    const items = group.items.slice(0, remaining)
    remaining -= items.length
    return [{ ...group, items, total: group.items.length }]
  })

  useEffect(() => {
    if (selectedId) document.getElementById(`requirement-${selectedId}`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  return (
    <div className="rm-enter space-y-3">
      {page.map(group => {
        const collapsed = !!collapsedGroups[group.key] && !expandMatches
        return (
        <section key={group.key} className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className={`flex items-center justify-between gap-2 bg-[var(--surface-secondary)] pe-2 text-xs font-semibold text-foreground transition-colors hover:bg-[var(--surface-row-hover)] ${collapsed ? '' : 'border-b border-separator'}`}>
            <h3 className="min-w-0 flex-1 wrap-anywhere">
              <button
                type="button"
                aria-expanded={!collapsed}
                onClick={() => toggleGroup(versionId, group.key)}
                className="flex w-full cursor-pointer items-center gap-1.5 px-3 py-2 text-start outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus)]"
              >
                <ChevronDown aria-hidden="true" className={`rm-chevron size-3.5 shrink-0 text-muted ${collapsed ? '-rotate-90' : ''}`} />
                {group.state && <StateGlyph state={group.state} />}
                {group.direction && <DirectionDot direction={group.direction} />}
                {group.isSquad && <Users aria-hidden="true" className="size-3.5 shrink-0 text-muted" />}
                <span>{group.label}</span>
                <span className="font-mono font-normal tabular-nums text-muted">{group.total}</span>
              </button>
            </h3>
            {onCreate && (
              <Button type="button" size="icon-xs" variant="ghost" aria-label={t('在{0}新建需求', group.label)} title={t('新建需求')} onClick={() => onCreate(group.direction, group.squadId)}>
                <Plus aria-hidden="true" className="size-3.5" />
              </Button>
            )}
          </div>
          <CollapsePanel open={!collapsed}>
            <div className="divide-y divide-separator">
              {group.items.map(item => {
                const childrenItems = subIssuesByParent.get(item.id) ?? []
                const hasDetails = childrenItems.length > 0 || item.projects.length > 0
                const open = hasDetails && (openRows[item.id] ?? (expandMatches || item.id === defaultExpanded))
                return (
                  <RequirementListRow
                    key={item.id}
                    requirement={item}
                    selection={selection}
                    versionName={versionNames?.get(item.versionId)}
                    childrenItems={childrenItems}
                    open={open}
                    checks={checks}
                    onToggleOpen={value => setOpen(versionId, item.id, value)}
                    onOpen={row => row.parentId || !onOpenSource ? onOpen(row) : onOpenSource(row, groups)}
                    onProject={onProject}
                    onGit={onGit}
                    onDirection={onDirection}
                  />
                )
              })}
            </div>
          </CollapsePanel>
        </section>
      )})}
      {requirements.length > visible && <div className="flex items-center justify-center gap-2 text-xs text-muted">
        {t('已显示')} {visible} / {requirements.length} {t('条')}
        <Button size="sm" type="button" variant="outline" onClick={() => setLimit(visible + 50)}>{t('显示更多需求')}</Button>
      </div>}
    </div>
  )
}
