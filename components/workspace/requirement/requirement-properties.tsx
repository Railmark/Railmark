'use client'

import { Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Requirement, Version } from '../../../lib/mygo'
import { useWorkspace } from '../../../lib/workspace-store'
import { Badge } from '../../ui/badge'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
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
  const [assignee, setAssignee] = useState(requirement.assignee ?? '')
  const [newLabel, setNewLabel] = useState('')
  const { busy, error, run } = useAsyncAction()

  useEffect(() => {
    setAssignee(requirement.assignee ?? '')
  }, [requirement.id, requirement.assignee])

  function saveMeta(nextAssignee: string, nextLabels: string[]): void {
    void run(() => updateMeta(requirement.id, {
      priority: requirement.priority || 'none',
      assignee: nextAssignee,
      labels: nextLabels,
    }))
  }

  function commitAssignee(): void {
    const clean = assignee.trim()
    if (clean === (requirement.assignee ?? '') || busy) return
    saveMeta(clean, requirement.labels ?? [])
  }

  function addLabel(): void {
    const clean = newLabel.trim()
    if (!clean || busy) return
    const current = requirement.labels ?? []
    setNewLabel('')
    if (current.includes(clean)) return
    saveMeta(requirement.assignee ?? '', [...current, clean])
  }

  function removeLabel(label: string): void {
    if (busy) return
    saveMeta(requirement.assignee ?? '', (requirement.labels ?? []).filter(item => item !== label))
  }

  return (
    <section aria-label="需求属性" className="space-y-3 pb-3">
      <SectionHeader title="属性" />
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
          <Input aria-label="负责人" placeholder="未指定" value={assignee} disabled={busy}
            className="text-xs"
            onChange={event => setAssignee(event.target.value)}
            onBlur={commitAssignee}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                commitAssignee()
              }
            }} />
        </dd>
        {version && (
          <>
            <dt className="text-muted">版本</dt>
            <dd className="truncate font-mono">{version.name}</dd>
          </>
        )}
        <dt className="text-muted">类型</dt>
        <dd><RequirementCategory category={requirement.category} /></dd>
        {requirement.direction && (
          <>
            <dt className="text-muted">方向</dt>
            <dd className="rm-prose">{requirement.direction}</dd>
          </>
        )}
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
          <div className="flex items-center gap-1">
            <Input aria-label="添加标签" placeholder="添加标签…" value={newLabel} disabled={busy || requirement.labels.length >= 8}
              className="flex-1 text-xs"
              onChange={event => setNewLabel(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addLabel()
                }
              }} />
            <Button type="button" size="icon-xs" variant="ghost" aria-label="确认添加标签"
              disabled={busy || !newLabel.trim() || requirement.labels.length >= 8} onClick={addLabel}>
              <Plus aria-hidden="true" />
            </Button>
          </div>
        </dd>
      </dl>
      <ErrorLine message={error} />
    </section>
  )
}
