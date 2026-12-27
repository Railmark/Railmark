'use client'

import { t } from '@/lib/i18n'
import { ListChecks, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Requirement } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityPicker } from '../shared/priority-picker'
import { SectionHeader } from '../shared/section-header'
import { StateGlyph } from '../shared/status'
import { SubIssueProgress } from '../shared/subissue-progress'
import { useAsyncAction } from '../shared/use-async-action'
import { RequirementListDate } from './requirement-list-date'
import styles from './requirement-detail.module.scss'

export function SubIssueList({ parentId, parentRevision, squadId, subIssues, onOpen, readOnly, pool }: {
  parentId: number
  parentRevision?: number
  squadId?: number
  readOnly?: boolean
  pool?: boolean
  subIssues: Requirement[]
  onOpen: (requirement: Requirement) => void
}) {
  const quickCreate = useWorkspace(state => state.quickCreateSubIssue)
  const saveEdit = useWorkspace(state => state.saveRequirementEdit)
  const [owner, setOwner] = useState({ name: '', actorId: 0 })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const { busy, error, run } = useAsyncAction()
  const inputRef = useRef<HTMLInputElement>(null)
  const done = subIssues.filter(child => child.state === 'done').length

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    const clean = title.trim()
    if (!clean || busy) return
    const ok = await run(() => quickCreate(parentId, clean, 'none', owner.name, owner.actorId, parentRevision))
    if (ok) {
      setTitle('')
      setOwner({ name: '', actorId: 0 })
      inputRef.current?.focus({ preventScroll: true })
    }
  }

  return (
    <section aria-labelledby="subissues-heading" className={styles.section}>
      <SectionHeader
        id="subissues-heading"
        actions={!readOnly && <Button size="xs" variant="ghost" className={styles.action}
          aria-label={!adding ? t('新建子任务') : undefined}
          aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {!adding && <Plus />}{adding ? t('取消') : t('添加')}
        </Button>}
        icon={!pool && <ListChecks aria-hidden="true" className="size-4 shrink-0" />}
        title={t('子任务')}
        meta={pool && subIssues.length ? <>
          <span className="text-xs font-normal text-muted tabular-nums">{done} / {subIssues.length}</span>
          <progress aria-label={t('子任务完成 {0} / {1}', done, subIssues.length)} value={done} max={subIssues.length}
            className="ms-1 h-1 w-16 overflow-hidden rounded-full accent-accent" />
        </> : <SubIssueProgress subIssues={subIssues} />}
      />
      {subIssues.length > 0 && (
        <ul className={cn(styles.subissueList, 'min-w-0')}>
          {subIssues.map(child => (
            <li key={child.id} className={cn(styles.subissueItem, 'flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm')}>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                {readOnly ? <StateGlyph state={child.state} /> : <RequirementStatusPicker requirement={child} compact />}
                <IssueKeyBadge issueKey={child.key} />
                <button type="button"
                  className={cn('min-w-0 flex-1 text-start wrap-anywhere hover:underline focus-visible:outline-ring',
                    child.state === 'done' && 'line-through text-muted')}
                  onClick={() => onOpen(child)}>
                  {child.title}
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {pool && !readOnly ? <RequirementListDate item={child} /> : child.plannedDate && <time dateTime={child.plannedDate} className="me-1 text-xs text-muted tabular-nums">{child.plannedDate.slice(5)}</time>}
                <ActorPicker compact disabled={busy || readOnly} actorId={child.assigneeActorId} value={child.assignee ?? ''} squadId={child.squadId ?? 0}
                  onChange={(next, assigneeActorId) => void run(async () => {
                    await saveEdit(child.id, { assigneeActorId, assignee:next, revision:child.revision })
                  })} />
                {!readOnly && <PriorityPicker requirement={child} compact />}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding && !readOnly && <form aria-label={t('新建子任务')} onSubmit={event => void submit(event)} className="flex flex-wrap items-center gap-2">
        <Input autoFocus ref={inputRef} aria-label={t('快速添加子任务')} placeholder={t('输入子任务标题…')}
          value={title} disabled={busy} onChange={event => setTitle(event.target.value)} className="min-w-32 flex-1" />
        <ActorPicker compact disabled={busy} value={owner.name} actorId={owner.actorId} squadId={squadId}
          onChange={(name, actorId) => setOwner({ name, actorId })} />
        <Button type="submit" size="sm" variant="outline" className="rounded-full" disabled={busy || !title.trim()}>
          {busy ? <Spinner /> : <Plus aria-hidden="true" />}{t('添加')}
        </Button>
      </form>}
      <ErrorLine message={error} />
    </section>
  )
}
