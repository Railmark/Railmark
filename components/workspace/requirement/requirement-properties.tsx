'use client'

import { Plus, SlidersHorizontal, X } from 'lucide-react'
import { useState } from 'react'
import type { Requirement, Version } from '../../../lib/mygo'
import { useWorkspace } from '../../../lib/workspace-store'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { ActorPicker } from '../shared/actor-picker'
import { DirectionPicker } from '../shared/direction-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityPicker } from '../shared/priority-picker'
import { SectionHeader } from '../shared/section-header'
import { RequirementCategory } from '../shared/status'
import { useAsyncAction } from '../shared/use-async-action'
import styles from './requirement-detail.module.scss'

export function RequirementProperties({ requirement, version }: {
  requirement: Requirement
  version?: Version
}) {
  const updateMeta = useWorkspace(state => state.updateRequirementMeta)
  const [newLabel, setNewLabel] = useState('')
  const [addingLabel, setAddingLabel] = useState(false)
  const { busy, error, run } = useAsyncAction()

  function saveMeta(nextAssignee: string, nextLabels: string[]): void {
    void run(() => updateMeta(requirement.id, {
      priority: requirement.priority || 'none',
      assignee: nextAssignee,
      labels: nextLabels,
    }))
  }

  function addLabel(): void {
    const clean = newLabel.trim()
    if (!clean || busy) return
    const current = requirement.labels ?? []
    setNewLabel('')
    setAddingLabel(false)
    if (current.includes(clean)) return
    saveMeta(requirement.assignee ?? '', [...current, clean])
  }

  function removeLabel(label: string): void {
    if (busy) return
    saveMeta(requirement.assignee ?? '', (requirement.labels ?? []).filter(item => item !== label))
  }

  return (
    <section aria-label="需求属性" className="space-y-3 pb-3">
      <SectionHeader title="属性" icon={<SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-muted" />} />
      <dl className={styles.propertyGrid}>
        <dt className="text-muted">状态</dt>
        <dd className="min-w-0">
          <RequirementStatusPicker requirement={requirement} className="h-auto px-0 py-0" />
        </dd>
        <dt className="text-muted">优先级</dt>
        <dd className="min-w-0">
          <PriorityPicker requirement={requirement} className="h-auto px-1 py-0.5" />
        </dd>
        <dt className="text-muted">负责人</dt>
        <dd className="min-w-0">
          <ActorPicker value={requirement.assignee ?? ''} disabled={busy}
            onChange={next => saveMeta(next, requirement.labels ?? [])} />
        </dd>
        {version && (
          <>
            <dt className="text-muted">版本</dt>
            <dd className="truncate font-mono">{version.name}</dd>
          </>
        )}
        <dt className="text-muted">类型</dt>
        <dd><RequirementCategory category={requirement.category} /></dd>
        <dt className="text-muted">业务线</dt>
        <dd className="min-w-0">
          <DirectionPicker requirement={requirement} />
        </dd>
        <dt className="self-start pt-1.5 text-muted">标签</dt>
        <dd className="space-y-1.5">
          {requirement.labels.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {requirement.labels.map(label => (
                <Badge key={label} variant="outline" className="gap-1 pe-1 text-xs font-normal">
                  <span>{label}</span>
                  <button type="button" aria-label={`移除标签 ${label}`} disabled={busy}
                    className="rounded-sm text-muted hover:text-foreground"
                    onClick={() => removeLabel(label)}>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          {addingLabel ? (
            <div className="flex items-center gap-1">
              <Input autoFocus aria-label="添加标签" placeholder="输入标签，回车确认…" value={newLabel} disabled={busy || requirement.labels.length >= 8}
                className="flex-1 text-xs"
                onChange={event => setNewLabel(event.target.value)}
                onBlur={() => {
                  if (!newLabel.trim()) setAddingLabel(false)
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addLabel()
                  } else if (event.key === 'Escape') {
                    setNewLabel('')
                    setAddingLabel(false)
                  }
                }} />
              <Button type="button" size="icon-xs" variant="outline" aria-label="确认添加标签"
                disabled={busy || !newLabel.trim() || requirement.labels.length >= 8} onClick={addLabel}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
          ) : (
            requirement.labels.length < 8 && (
              <Button type="button" size="xs" variant="ghost" disabled={busy}
                className="-ms-1.5 h-6 gap-1 px-1.5 text-xs text-muted hover:text-foreground"
                onClick={() => setAddingLabel(true)}>
                <Plus aria-hidden="true" className="size-3" />
                <span>添加标签</span>
              </Button>
            )
          )}
        </dd>
      </dl>
      <ErrorLine message={error} />
    </section>
  )
}
