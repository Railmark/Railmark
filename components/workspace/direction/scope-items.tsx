'use client'

import { CalendarRange } from 'lucide-react'
import { useState } from 'react'
import { requirementStateLabel } from '../../../lib/constants'
import type { Requirement, Workspace } from '../../../lib/mygo'
import { buildSubIssueMap } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { StateGlyph } from '../shared/status'
import { BatchPlanning } from '../version/batch-planning'

export function ScopeItems({ data, items, onOpen, target, readOnly }: {
  data: Workspace
  target?: number
  readOnly: boolean
  items: Requirement[]
  onOpen?: (requirement: Requirement) => void
}) {
  const [moving, setMoving] = useState<number>()
  const openRequirement = useWorkspace(state => state.openRequirement)
  const children = buildSubIssueMap(items)
  const parents = items.filter(item => !item.parentId)
  const parentIds = new Set(parents.map(parent => parent.id))
  const orphans = items.filter(item => item.parentId && !parentIds.has(item.parentId))
  const rows = [...parents.flatMap(item => [item, ...(children.get(item.id) ?? [])]), ...orphans]
  if (!items.length) return <p className="text-xs text-muted">尚未安排需求</p>
  return (
    <>
      {!readOnly && moving && (
        <BatchPlanning data={data} ids={[moving]} initialVersionId={target} onClose={() => setMoving(undefined)} />
      )}
      <ul className="max-h-60 divide-y divide-separator overflow-auto scrollbar">
        {rows.map(item => (
          <li key={item.id} className={`flex items-center gap-1 ${item.parentId ? 'ps-5' : ''}`}>
            <Button type="button" variant="ghost" size="xs" className="h-auto min-h-8 min-w-0 flex-1 justify-start gap-2 py-1 font-normal"
              onClick={() => onOpen ? onOpen(item) : openRequirement(item.id, item.versionId)}>
              <StateGlyph state={item.state} />
              <span className="sr-only">{requirementStateLabel(item.state)}</span>
              <span className="shrink-0 font-mono text-xs text-muted">{item.key}</span>
              {item.parentId > 0 && !parentIds.has(item.parentId) && <span>父项待核对</span>}
              <span className="min-w-0 truncate">{item.title}</span>
              <span className="ms-auto max-w-1/3 truncate text-muted">
                {item.assigneeActorId ? `${item.assignee} · #${item.assigneeActorId}` : item.assignee ? `${item.assignee} · 待核对` : '未指派'}
              </span>
            </Button>
            {!item.parentId && !readOnly && (
              <Button type="button" variant="ghost" size="xs" aria-label={`调整 ${item.key} 的版本`} disabled={!!moving}
                onClick={() => setMoving(item.id)}>
                <CalendarRange />{item.versionId ? '移版' : '排期'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
