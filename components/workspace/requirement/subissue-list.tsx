'use client'

import { ListChecks, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Requirement } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Spinner } from '../../ui/spinner'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { IssueKeyBadge } from '../shared/issue-key-badge'
import { PriorityPicker } from '../shared/priority-picker'
import { SectionHeader } from '../shared/section-header'
import { SubIssueProgress } from '../shared/subissue-progress'
import { useAsyncAction } from '../shared/use-async-action'
import styles from './requirement-detail.module.scss'

export function SubIssueList({ parentId, subIssues, onOpen }: {
  parentId: number
  subIssues: Requirement[]
  onOpen: (requirement: Requirement) => void
}) {
  const quickCreate = useWorkspace(state => state.quickCreateSubIssue)
  const updateMeta = useWorkspace(state => state.updateRequirementMeta)
  const [title, setTitle] = useState('')
  const { busy, error, run } = useAsyncAction()
  const inputRef = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault()
    const clean = title.trim()
    if (!clean || busy) return
    const ok = await run(() => quickCreate(parentId, clean, 'none', ''))
    if (ok) {
      setTitle('')
      inputRef.current?.focus({ preventScroll: true })
    }
  }

  return (
    <section aria-labelledby="subissues-heading" className="space-y-2">
      <SectionHeader
        id="subissues-heading"
        icon={<ListChecks aria-hidden="true" className="size-4 shrink-0" />}
        title="子任务"
        meta={<SubIssueProgress subIssues={subIssues} />}
      />
      {subIssues.length > 0 && (
        <ul className={cn(styles.subissueList, 'divide-y divide-border/60')}>
          {subIssues.map(child => (
            <li key={child.id} className={cn(styles.subissueItem, 'flex items-center justify-between gap-2 px-2.5 py-1.5 text-sm')}>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <RequirementStatusPicker requirement={child} compact />
                <IssueKeyBadge issueKey={child.key} />
                <button type="button"
                  className={cn('min-w-0 flex-1 truncate text-start hover:underline focus-visible:outline-ring',
                    child.state === 'done' && 'line-through text-muted')}
                  onClick={() => onOpen(child)}>
                  {child.title}
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <ActorPicker compact value={child.assignee ?? ''}
                  onChange={next => void run(() => updateMeta(child.id, {
                    priority: child.priority || 'none',
                    assignee: next,
                    labels: child.labels ?? [],
                  }))} />
                <PriorityPicker requirement={child} compact />
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={event => void submit(event)} className="flex items-center gap-2">
        <Input ref={inputRef} aria-label="快速添加子任务" placeholder="输入子任务标题，回车快速添加…"
          value={title} disabled={busy} onChange={event => setTitle(event.target.value)} className="flex-1" />
        <Button type="submit" size="sm" variant="outline" className="rounded-lg" disabled={busy || !title.trim()}>
          {busy ? <Spinner /> : <Plus aria-hidden="true" />}添加
        </Button>
      </form>
      <ErrorLine message={error} />
    </section>
  )
}
