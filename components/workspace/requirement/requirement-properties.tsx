'use client'

import { t } from '@/lib/i18n'
import { Plus, SlidersHorizontal, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { priorityLabel } from '@/lib/constants'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Version } from '@/lib/mygo'
import { displayDate } from '@/lib/workspace-data'
import { useWorkspace } from '@/lib/workspace-store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { VersionDatePicker } from '@/components/editors/version-date-picker'
import { ActorPicker } from '../shared/actor-picker'
import { DirectionPicker } from '../shared/direction-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityPicker } from '../shared/priority-picker'
import { SectionHeader } from '../shared/section-header'
import { SquadPicker } from '../shared/squad-picker'
import { RequirementCategory, Status } from '../shared/status'
import { useAsyncAction } from '../shared/use-async-action'
import { CategoryPicker, HumanRolePicker, VersionPicker } from './property-pickers'
import styles from './requirement-detail.module.scss'

export function RequirementProperties({ requirement, version, versions = [], editing, toggle, hideHeader }: {
  requirement: Requirement
  version?: Version
  versions?: Version[]
  editing?: boolean
  toggle?: ReactNode
  hideHeader?: boolean
}) {
  const plannedDateId = useId()
  const squads = useTeamStore(state => state.squads)
  const edit = useWorkspace(s => s.saveRequirementEdit)
  const actors = useTeamStore(s => s.actors)
  const display = (id?: number) => id ? (actors.find(a => a.id === id)?.displayName ?? t('待核对')) : t('未指定')
  const assigned = actors.find(a => a.id === requirement.assigneeActorId && a.kind === 'human')
  const [newLabel, setNewLabel] = useState('')
  const [addingLabel, setAddingLabel] = useState(false)
  const { busy, error, run } = useAsyncAction()

  const locked = !!editing || version?.state === 'released'
  function save(changes: Parameters<typeof edit>[1]) {
    return run(async () => { await edit(requirement.id, { ...changes, revision: requirement.revision }) })
  }

  async function addLabel() {
    const clean = newLabel.trim()
    if (!clean || busy) return
    const current = requirement.labels ?? []
    if (!current.includes(clean) && !await save({ labels: [...current, clean] })) return
    setNewLabel('')
    setAddingLabel(false)
  }

  function removeLabel(label: string): void {
    void save({ labels: requirement.labels.filter(item => item !== label) })
  }

  const allVersions = versions.length > 0 ? versions : (version ? [version] : [])
  const pillRow = '-ms-1.5 h-7 rounded-full px-1.5 text-xs'

  return (
    <section aria-label={t('需求属性')} className="space-y-1">
      {!hideHeader && (
        <SectionHeader
          title={t('属性')}
          actions={toggle ? <div className="flex items-center">{toggle}</div> : undefined}
          icon={<SlidersHorizontal aria-hidden="true" className="size-4 shrink-0 text-muted" />}
        />
      )}
      <dl className={styles.propertyGrid}>
        <dt className="text-muted">{t('状态')}</dt>
        <dd className="min-w-0">
          {locked ? <Status state={requirement.state} />
            : <RequirementStatusPicker requirement={requirement} className="-ms-0.5 h-7 rounded-full px-0" />}
        </dd>
        <dt className="text-muted">{t('优先级')}</dt>
        <dd className="min-w-0">
          {locked ? priorityLabel(requirement.priority)
            : <PriorityPicker requirement={requirement} className={pillRow} />}
        </dd>
        <dt className="text-muted">{t('负责人')}</dt>
        <dd className="min-w-0">
          <ActorPicker actorId={requirement.assigneeActorId} value={requirement.assignee ?? ''} squadId={requirement.squadId ?? 0} disabled={busy || locked}
            onChange={(assignee, assigneeActorId) => void save({ assignee, assigneeActorId })} />
          {requirement.assignee && !requirement.assigneeActorId && <p className="text-xs text-warning">{t('待认领关联')}</p>}
        </dd>
        <dt className="text-muted">{t('版本')}</dt>
        <dd className="min-w-0">
          {locked || requirement.parentId ? (
            <span className="block truncate text-xs">{version?.name ?? (requirement.versionId ? t('待核对') : t('未入版'))}</span>
          ) : (
            <VersionPicker value={requirement.versionId} versions={allVersions} disabled={busy}
              onChange={versionId => void save({ versionId })} />
          )}
        </dd>
        <dt className="text-muted">{t('计划日')}</dt>
        <dd className="min-w-0 [&_button]:-ms-1.5 [&_button]:h-7 [&_button]:w-auto [&_button]:rounded-full [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-1.5 [&_button]:text-xs [&_button:hover]:bg-default/60">
          {locked ? <span className="text-xs tabular-nums">{requirement.plannedDate || t('未定日期')}</span> :
            <VersionDatePicker id={plannedDateId} value={requirement.plannedDate || ''} label={t('计划日')}
              emptyLabel={t('未定日期')} compact disabled={busy} onChange={plannedDate => void save({ plannedDate })} />}
        </dd>
        <div className="col-span-2 my-1.5 border-t border-separator/70" />
        {squads.length > 0 && (
          <>
            <dt className="text-muted">{t('归属小队')}</dt>
            <dd className="min-w-0">
              <SquadPicker
                value={requirement.squadId ?? 0}
                disabled={busy || locked}
                onChange={squadId => void save({ squadId })}
              />
            </dd>
          </>
        )}
        {!requirement.parentId && <>
          <dt className="text-muted">{t('产品确认人')}</dt>
          <dd className="min-w-0">
            {locked ? <span className="block truncate text-xs">{display(requirement.productActorId)}</span> : (
              <HumanRolePicker roleLabel={t('产品确认人')} actorId={requirement.productActorId} disabled={busy}
                onChange={productActorId => void save({ productActorId })} />
            )}
          </dd>
          <dt className="text-muted">{t('研发接收人')}</dt>
          <dd className="min-w-0">
            {locked ? <span className="block truncate text-xs">{display(requirement.engineerId || assigned?.id)}</span> : (
              <HumanRolePicker roleLabel={t('研发接收人')} actorId={requirement.engineerId || assigned?.id} disabled={busy}
                onChange={engineerId => void save({ engineerId })} />
            )}
          </dd>
        </>}
        <dt className="text-muted">{t('类型')}</dt>
        <dd className="min-w-0">
          {locked ? <RequirementCategory category={requirement.category} /> : (
            <CategoryPicker value={requirement.category} disabled={busy} onChange={category => void save({ category })} />
          )}
        </dd>
        <dt className="text-muted">{t('业务线')}</dt>
        <dd className="min-w-0">
          {locked ? <span className="text-xs">{requirement.direction || t('未归属')}</span> : <DirectionPicker requirement={requirement} />}
        </dd>
        <dt className="self-start pt-1.5 text-muted">{t('标签')}</dt>
        <dd className="space-y-1.5">
          {requirement.labels.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {requirement.labels.map(label => (
                <Badge key={label} variant="outline" className="max-w-full min-w-0 gap-1 pe-1 text-xs font-normal">
                  <span className="min-w-0 truncate">{label}</span>
                  <button type="button" aria-label={t('移除标签 {0}', label)} disabled={busy || locked}
                    className="relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-default/70 hover:text-foreground disabled:pointer-events-none disabled:opacity-50 after:absolute after:-inset-1"
                    onClick={() => removeLabel(label)}>
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          {addingLabel ? (
            <div className="flex items-center gap-1">
              <Input autoFocus aria-label={t('添加标签')} placeholder={t('输入标签，回车确认…')} value={newLabel} disabled={busy || locked || requirement.labels.length >= 8}
                className="flex-1 text-xs"
                onChange={event => setNewLabel(event.target.value)}
                onBlur={() => {
                  if (!newLabel.trim()) setAddingLabel(false)
                }}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void addLabel()
                  } else if (event.key === 'Escape') {
                    setNewLabel('')
                    setAddingLabel(false)
                  }
                }} />
              <Button type="button" size="icon-xs" variant="outline" aria-label={t('确认添加标签')}
                disabled={busy || locked || !newLabel.trim() || requirement.labels.length >= 8} onClick={() => void addLabel()}>
                <Plus aria-hidden="true" />
              </Button>
            </div>
          ) : (
            requirement.labels.length < 8 && (
              <Button type="button" size="xs" variant="ghost" disabled={busy || locked}
                className="-ms-1.5 h-6 gap-1 rounded-full px-1.5 text-xs text-muted hover:text-foreground"
                onClick={() => setAddingLabel(true)}>
                <Plus aria-hidden="true" className="size-3" />
                <span>{t('添加标签')}</span>
              </Button>
            )
          )}
        </dd>
        <dt className="text-muted">{t('更新时间')}</dt>
        <dd><time className="text-xs tabular-nums text-muted" dateTime={requirement.updatedAt}>{displayDate(requirement.updatedAt, 'time') || '—'}</time></dd>
      </dl>
      <ErrorLine message={error} />
    </section>
  )
}
