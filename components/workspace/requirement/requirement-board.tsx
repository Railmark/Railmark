'use client'

import { t } from '@/lib/i18n'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { REQUIREMENT_STATES } from '@/lib/constants'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { OpenSource } from '@/lib/requirement-source'
import type { Requirement } from '@/lib/mygo'
import { cn, readableError } from '@/lib/utils'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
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
  hideStates?: Readonly<Record<string, true>>
  defaultDirection?: string
  defaultSquadId?: number
  readOnly?: boolean
  versionNamesById?: ReadonlyMap<number, string>
  onQuickCreate?: (state: string) => void
  onOpenSource?: OpenSource
  onOpen: (requirement: Requirement) => void
}

export function RequirementBoard({
  versionId, requirements, subIssuesByParent, checks, showAllColumns = false, hideStates,
  defaultDirection = '', defaultSquadId = 0, readOnly = false, versionNamesById, onQuickCreate, onOpen, onOpenSource,
}: BoardProps) {
  const data = useWorkspace(state => state.data)
  const moveRequirementState = useWorkspace(state => state.moveRequirementState)
  const reload = useWorkspace(state => state.reload)
  const [draggingId, setDraggingId] = useState<number>()
  const [dropState, setDropState] = useState<string>()
  const [moveError, setMoveError] = useState('')
  const [limits, setLimits] = useState<Record<string, number>>({})
  const [addingLane, setAddingLane] = useState<string>()
  const [draftTitle, setDraftTitle] = useState('')
  const [savingLane, setSavingLane] = useState(false)
  const addKey = useRef<{ sig: string, key: string }>({ sig: '', key: '' })

  const released = new Set(data?.versions.filter(v => v.state === 'released').map(v => v.id))
  const populated = new Set(requirements.map(req => req.state))
  const columns = REQUIREMENT_STATES.filter(col =>
    (!hideStates?.[col.id] || populated.has(col.id)) && (showAllColumns || CORE_LANE_IDS.has(col.id) || populated.has(col.id)))

  function openCard(item: Requirement) {
    if (!onOpenSource) return onOpen(item)
    onOpenSource(item, columns.map(col => ({
      key: col.id, label: col.label, state: col.id, items: requirements.filter(row => row.state === col.id),
    })))
  }

  async function handleDrop(targetState: string): Promise<void> {
    const id = draggingId
    setDraggingId(undefined)
    setDropState(undefined)
    if (!id) return
    const item = requirements.find(r => r.id === id)
    if (!item || readOnly || released.has(item.versionId) || item.state === targetState) return
    setMoveError('')
    try {
      await moveRequirementState(id, targetState, item.sortOrder, item.revision)
    } catch (problem) {
      setMoveError(readableError(problem))
    }
  }

  async function submitQuickAdd(laneState: string): Promise<void> {
    const title = draftTitle.trim()
    if (!title || savingLane) return
    const targetVersion = versionId ?? 0
    if (readOnly || released.has(targetVersion)) return
    setSavingLane(true)
    setMoveError('')
    const sig = `${targetVersion}:${laneState}:${title}`
    if (addKey.current.sig !== sig) addKey.current = { sig, key: crypto.randomUUID() }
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
        squadId: defaultSquadId,
        workflowId: 0,
        background: '',
        implementation: '',
        scope: '',
        acceptance: '',
        sourceUrl: '',
        projects: [],
      }, addKey.current.key)
      addKey.current = { sig: '', key: '' }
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
      <ScrollArea horizontal scrollbarSize="thin" className="w-full" viewportProps={{ size: 0, className: 'w-full pb-1' }}>
        <div className={styles.boardGrid} style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(var(--lane-min), 1fr))` }}>
        {columns.map(col => {
          const cards = requirements.filter(r => r.state === col.id)
          const limit = limits[col.id] ?? 40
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
                {!readOnly && !released.has(versionId ?? 0) && <Button type="button" size="icon-xs" variant="ghost" aria-label={t('在{0}快速添加需求', col.label)}
                  onClick={() => { if (onQuickCreate) onQuickCreate(col.id); else { setAddingLane(col.id); setDraftTitle('') } }}>
                  <Plus aria-hidden="true" className="size-3.5" />
                </Button>}
              </header>
              <div className="space-y-2">
                {cards.slice(0, limit).map(item => (
                  <RequirementBoardCard
                    key={item.id}
                    requirement={item}
                    subIssues={subIssuesByParent.get(item.id) ?? []}
                    checks={checks}
                    versionName={versionNamesById?.get(item.versionId)}
                    showDirection={!defaultDirection}
                    readOnly={readOnly || released.has(item.versionId)}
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
                    onOpen={openCard}
                  />
                ))}
                {cards.length > limit && (
                  <Button type="button" variant="ghost" size="xs" className="w-full"
                    onClick={() => setLimits({ ...limits, [col.id]: limit + 40 })}>{t('再显示')} {Math.min(40, cards.length - limit)} {t('条')}</Button>
                )}
                {addingLane === col.id && (
                  <form className="space-y-1.5 rounded-lg border border-border bg-surface p-2"
                    onSubmit={e => { e.preventDefault(); void submitQuickAdd(col.id) }}>
                    <Input autoFocus value={draftTitle} disabled={savingLane} placeholder={t('输入需求标题，回车创建…')}
                      className="text-xs"
                      onChange={e => setDraftTitle(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Escape') { setAddingLane(undefined); setDraftTitle('') } }} />
                    <div className="flex justify-end gap-1">
                      <Button type="button" size="xs" variant="ghost" onClick={() => setAddingLane(undefined)}>{t('取消')}</Button>
                      <Button type="submit" size="xs" isPending={savingLane} disabled={savingLane || !draftTitle.trim()}>{t('创建')}</Button>
                    </div>
                  </form>
                )}
              </div>
            </section>
          )
        })}
        </div>
      </ScrollArea>
    </div>
  )
}
