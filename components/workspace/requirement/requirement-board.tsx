'use client'

import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { REQUIREMENT_STATES } from '../../../lib/constants'
import type { GitChecksByDirectory } from '../../../lib/git-checks'
import type { Requirement } from '../../../lib/mygo'
import { cn, readableError } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { StateGlyph } from '../shared/status'
import { RequirementBoardCard } from './requirement-board-card'
import styles from './requirement-board.module.scss'

interface BoardProps {
  requirements: Requirement[]
  subIssuesByParent: Map<number, Requirement[]>
  checks: GitChecksByDirectory
  onOpen: (requirement: Requirement) => void
}

export function RequirementBoard({ requirements, subIssuesByParent, checks, onOpen }: BoardProps) {
  const moveRequirementState = useWorkspace(state => state.moveRequirementState)
  const [showAllColumns, setShowAllColumns] = useState(false)
  const [draggingId, setDraggingId] = useState<number>()
  const [dropState, setDropState] = useState<string>()
  const [moveError, setMoveError] = useState('')

  const columns = REQUIREMENT_STATES.filter(col =>
    showAllColumns || (col.id !== 'backlog' && col.id !== 'canceled') || requirements.some(r => r.state === col.id))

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

  return (
    <div className="rm-enter space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted">拖拽卡片到对应状态列，或通过卡片内状态图标直接调整</p>
        <Button type="button" size="xs" variant="ghost" onClick={() => setShowAllColumns(v => !v)}>
          {showAllColumns ? <EyeOff aria-hidden="true" className="size-3.5" /> : <Eye aria-hidden="true" className="size-3.5" />}
          {showAllColumns ? '隐藏归档列' : '显示待规划/已取消'}
        </Button>
      </div>
      <ErrorLine message={moveError} />
      <div className="flex gap-3 overflow-x-auto pb-2 scrollbar">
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
                </div>
                <span className="text-xs tabular-nums text-muted">{cards.length}</span>
              </header>
              <div className="space-y-2">
                {cards.map(item => (
                  <RequirementBoardCard
                    key={item.id}
                    requirement={item}
                    subIssues={subIssuesByParent.get(item.id) ?? []}
                    checks={checks}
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
                {cards.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border/70 px-2 py-4 text-center text-xs text-muted">
                    暂无需求
                  </p>
                )}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
