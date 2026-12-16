'use client'

import { ScrollShadow } from '@heroui/react/scroll-shadow'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { REQUIREMENT_STATES } from '../../../lib/constants'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import { cn, readableError } from '../../../lib/utils'
import { WorkspaceAdapter } from '../../../lib/workspace-adapter'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { StateGlyph } from '../shared/status'
import { RequirementBoardCard } from './requirement-board-card'
import styles from './requirement-board.module.scss'

const CORE_LANE_IDS = new Set(['todo', 'in_progress', 'in_review', 'done'])

interface BoardProps {
  versionId?: number
  requirements: Requirement[]
  subIssuesByParent: Map<number, Requirement[]>
  checks: GitChecksByDirectory
  showAllColumns?: boolean
  defaultDirection?: string
  versionNamesById?: ReadonlyMap<number, string>
  onOpen: (requirement: Requirement) => void
}

export function RequirementBoard({
  versionId, requirements, subIssuesByParent, checks, showAllColumns = false,
  defaultDirection = '', versionNamesById, onOpen,
}: BoardProps) {
  const data = useWorkspace(state => state.data)
  const moveRequirementState = useWorkspace(state => state.moveRequirementState)
  const reload = useWorkspace(state => state.reload)
  const [draggingId, setDraggingId] = useState<number>()
  const [dropState, setDropState] = useState<string>()
  const [moveError, setMoveError] = useState('')
  const [addingLane, setAddingLane] = useState<string>()
  const [draftTitle, setDraftTitle] = useState('')
  const [savingLane, setSavingLane] = useState(false)

  const columns = REQUIREMENT_STATES.filter(col =>
    showAllColumns || CORE_LANE_IDS.has(col.id))

  async function handleDrop(targetState: string): Promise<void> {
    const id = draggingId
    setDraggingId(undefined)
    setDropState(undefined)
    if (!id) return
    const item = requirements.find(r => r.id === id)
    if (!item || item.state === targetState) return
    setMoveError('')
    try {
      await moveRequirementState(id, targetState, item.sortOrder)
    } catch (problem) {
      setMoveError(readableError(problem))
    }
  }

  async function submitQuickAdd(laneState: string): Promise<void> {
    const title = draftTitle.trim()
    if (!title || savingLane) return
    const targetVersion = versionId ?? requirements[0]?.versionId ?? data?.versions.find(v => v.state === 'open')?.id ?? data?.versions[0]?.id ?? 0
    if (!targetVersion) return
    setSavingLane(true)
    setMoveError('')
    try {
      await WorkspaceAdapter.saveRequirement({
        id: 0,
        versionId: targetVersion,
        parentId: 0,
        title,
        category: 'business',
        direction: defaultDirection,
        state: laneState,
        priority: 'medium',
        assignee: '',
        labels: [],
        background: '',
        implementation: '',
        scope: '',
        acceptance: '',
        sourceUrl: '',
        projects: [],
      })
      await reload()
      setDraftTitle('')
      setAddingLane(undefined)
    } catch (problem) {
      setMoveError(readableError(problem))
    } finally {
      setSavingLane(false)
    }
  }

  return (
    <div className="rm-enter space-y-2">
      <ErrorLine message={moveError} />
      <ScrollShadow orientation="horizontal" size={28} className="w-full pb-1 scrollbar">
        <div className={cn(styles.boardGrid, showAllColumns && styles.boardGridExpanded)}>
        {columns.map(col => {
          const cards = requirements.filter(r => r.state === col.id)
          const activeDrop = dropState === col.id
          return (
            <section key={col.id} aria-label={col.label}
              onDragOver={event => {
                if (!draggingId) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dropState !== col.id) setDropState(col.id)
              }}
              onDragLeave={() => {
                if (dropState === col.id) setDropState(undefined)
              }}
              onDrop={event => {
                event.preventDefault()
                void handleDrop(col.id)
              }}
              className={cn(styles.lane, activeDrop && styles.laneActive)}>
              <header className="mb-2 flex items-center justify-between px-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <StateGlyph state={col.id} />
                  <span>{col.label}</span>
                  <span className="font-normal tabular-nums text-muted">{cards.length}</span>
                </div>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={`在${col.label}快速添加需求`}
                  onClick={() => { setAddingLane(col.id); setDraftTitle('') }}>
                  <Plus aria-hidden="true" className="size-3.5" />
                </Button>
              </header>
              <div className="space-y-2">
                {cards.map(item => (
                  <RequirementBoardCard
                    key={item.id}
                    requirement={item}
                    subIssues={subIssuesByParent.get(item.id) ?? []}
                    checks={checks}
                    versionName={versionNamesById?.get(item.versionId)}
                    showDirection={!defaultDirection}
                    dragging={draggingId === item.id}
                    onDragStart={(id, dt) => {
                      setDraggingId(id)
                      dt.effectAllowed = 'move'
                      dt.setData('text/plain', String(id))
                    }}
                    onDragEnd={() => {
                      setDraggingId(undefined)
                      setDropState(undefined)
                    }}
                    onOpen={onOpen}
                  />
                ))}
                {addingLane === col.id && (
                  <form className="space-y-1.5 rounded-lg border border-border bg-surface p-2"
                    onSubmit={e => { e.preventDefault(); void submitQuickAdd(col.id) }}>
                    <Input autoFocus value={draftTitle} disabled={savingLane} placeholder="输入需求标题，回车创建…"
                      className="text-xs"
                      onChange={e => setDraftTitle(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Escape') { setAddingLane(undefined); setDraftTitle('') } }} />
                    <div className="flex justify-end gap-1">
                      <Button type="button" size="xs" variant="ghost" onClick={() => setAddingLane(undefined)}>取消</Button>
                      <Button type="submit" size="xs" isPending={savingLane} disabled={savingLane || !draftTitle.trim()}>创建</Button>
                    </div>
                  </form>
                )}
              </div>
            </section>
          )
        })}
        </div>
      </ScrollShadow>
    </div>
  )
}
