'use client'

import { useEffect, useState } from 'react'
import { PRIORITIES, REQUIREMENT_STATES, priorityRank } from '../../../lib/constants'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import type { GitRequest } from '../../../lib/types'
import { emptyOpenRows, useVersionLists, type VersionGroupBy } from '../version/version-list-state'
import { StateGlyph } from '../shared/status'
import { RequirementListRow } from './requirement-list-row'

interface ListProps {
  versionId: number
  requirements: Requirement[]
  subIssuesByParent: Map<number, Requirement[]>
  groupBy: VersionGroupBy
  selectedId: number
  checks: GitChecksByDirectory
  onOpen: (requirement: Requirement) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
}

function groupRequirements(items: Requirement[], groupBy: VersionGroupBy): Array<{ key: string, label: string, state?: string, items: Requirement[] }> {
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
  const map = Map.groupBy(items, item => item.direction || '未分组')
  return [...map].map(([direction, groupItems]) => ({ key: direction, label: direction, items: groupItems }))
}

export function RequirementList({ versionId, requirements, subIssuesByParent, groupBy, selectedId, checks, onOpen, onProject, onGit }: ListProps) {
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
    <div className="rm-enter space-y-4">
      {groups.map(group => (
        <section key={group.key}>
          <h3 className="flex items-center gap-2 border-b px-1.5 pb-1.5 text-sm font-semibold text-foreground/85 wrap-anywhere">
            {group.state && <StateGlyph state={group.state} />}
            <span>{group.label}</span>
            <span className="text-xs font-normal tabular-nums text-muted">{group.items.length}</span>
          </h3>
          <div className="divide-y divide-border/60">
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
                />
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
