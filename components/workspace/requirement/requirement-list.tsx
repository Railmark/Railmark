'use client'

import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { normalizeDirectionName } from '../../../lib/business-lines'
import { PRIORITIES, REQUIREMENT_STATES, priorityRank } from '../../../lib/constants'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { Button } from '../../ui/button'
import { emptyOpenRows, useVersionLists, type VersionGroupBy } from '../version/version-list-state'
import { DirectionDot } from '../shared/direction-badge'
import { StateGlyph } from '../shared/status'
import { RequirementListRow } from './requirement-list-row'

interface ListProps {
  versionId: number
  requirements: Requirement[]
  subIssuesByParent: Map<number, Requirement[]>
  groupBy: VersionGroupBy
  selectedId: number
  checks: GitChecksByDirectory
  onCreate?: () => void
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
  onDirection?: (direction: string) => void
}

function groupRequirements(items: Requirement[], groupBy: VersionGroupBy): Array<{ key: string, label: string, state?: string, direction?: string, items: Requirement[] }> {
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
  const map = Map.groupBy(items, item => normalizeDirectionName(item.direction) || '未设业务线')
  return [...map].map(([direction, groupItems]) => ({
    key: direction,
    label: direction,
    direction: direction === '未设业务线' ? '' : direction,
    items: groupItems,
  }))
}

export function RequirementList({ versionId, requirements, subIssuesByParent, groupBy, selectedId, checks, onCreate, onOpen, onProject, onGit, onDirection }: ListProps) {
  const openRows = useVersionLists(state => state.openRows[versionId] ?? emptyOpenRows)
  const setOpen = useVersionLists(state => state.setOpen)
  const [initialExpanded] = useState(requirements[0]?.id)
  const preferred = selectedId || initialExpanded
  const defaultExpanded = requirements.find(item => item.id === preferred)?.id ?? requirements[0]?.id
  const groups = groupRequirements(requirements, groupBy)

  useEffect(() => {
    if (selectedId) document.getElementById(`requirement-${selectedId}`)?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  return (
    <div className="rm-enter space-y-3.5">
      {groups.map(group => (
        <section key={group.key} className="overflow-hidden rounded-xl border border-border bg-surface">
          <h3 className="flex items-center justify-between gap-2 border-b border-separator bg-[var(--surface-secondary)] px-3 py-1.5 text-xs font-semibold text-foreground wrap-anywhere">
            <span className="flex items-center gap-2">
              {group.state && <StateGlyph state={group.state} />}
              {group.direction && <DirectionDot direction={group.direction} />}
              <span>{group.label}</span>
              <span className="font-mono font-normal tabular-nums text-muted">{group.items.length}</span>
            </span>
            {onCreate && (
              <Button type="button" size="icon-xs" variant="ghost" aria-label={`在${group.label}新建需求`} title="新建需求" onClick={onCreate}>
                <Plus aria-hidden="true" className="size-3.5" />
              </Button>
            )}
          </h3>
          <div className="divide-y divide-separator">
            {group.items.map(item => {
              const childrenItems = subIssuesByParent.get(item.id) ?? []
              const hasDetails = childrenItems.length > 0 || item.projects.length > 0
              const open = hasDetails && (openRows[item.id] ?? item.id === defaultExpanded)
              return (
                <RequirementListRow
                  key={item.id}
                  requirement={item}
                  childrenItems={childrenItems}
                  open={open}
                  checks={checks}
                  onToggleOpen={value => setOpen(versionId, item.id, value)}
                  onOpen={onOpen}
                  onProject={onProject}
                  onGit={onGit}
                  onDirection={onDirection}
                />
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
