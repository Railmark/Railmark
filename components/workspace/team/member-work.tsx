'use client'

import { t } from '@/lib/i18n'
import { useState } from 'react'
import type { TeamActor } from '@/lib/cloud/types'
import { useWorkspace } from '@/lib/workspace-store'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { memberLabel } from './staffing-data'
import { useStaffingWrite } from './use-staffing-write'

export function MemberProfile({ actor, onClose, compact = false }: {
  actor: TeamActor
  onClose: () => void
  compact?: boolean
}) {
  const revision = useWorkspace(s => s.data?.planning?.revision ?? 0)
  const { busy, save, error, changed, review } = useStaffingWrite(revision, onClose)
  const [name, setName] = useState(actor.displayName)
  const [roles, setRoles] = useState(actor.jobs?.join('、') ?? '')
  const jobs = [...new Set(roles.split(/[,、，]/).map(s => s.trim()).filter(Boolean))]

  return (
    <form
      data-workspace-dirty={name !== actor.displayName || roles !== (actor.jobs?.join('、') ?? '')}
      className={compact ? 'space-y-3' : 'max-w-2xl space-y-3 border-b border-separator pb-3'}
      onSubmit={e => {
        e.preventDefault()
        if (name.trim()) void save({ kind: 'profile', actorId: actor.id, displayName: name.trim(), jobs })
      }}
    >
      <fieldset disabled={busy} className={compact ? 'grid min-w-0 gap-2.5' : 'grid min-w-0 gap-3 sm:grid-cols-2'}>
        <Field id="staff-name" label={t('成员姓名')} required>
          <Input id="staff-name" autoFocus value={name} required onChange={e => setName(e.target.value)} />
        </Field>
        <Field id="staff-jobs" label={t('岗位')} description={t('多个岗位用顿号或逗号分隔，不改变团队权限。')}>
          <Input id="staff-jobs" value={roles} placeholder={t('研发、测试')} onChange={e => setRoles(e.target.value)} />
        </Field>
      </fieldset>
      {changed && (
        <div role="alert" className="text-xs">
          {t('当前资料为')} {memberLabel(actor)} · {actor.jobs?.join('、') || t('未设置岗位')}。
          <Button type="button" variant="outline" size="xs" onClick={review}>{t('继续编辑草稿')}</Button>
        </div>
      )}
      <ErrorLine message={error} />
      {error && !changed && <ReloadPlanning />}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="outline" size="xs" className="rounded-full" disabled={busy} onClick={onClose}>{t('取消')}</Button>
        <Button type="submit" size="xs" className="rounded-full" disabled={!name.trim() || busy || changed} isPending={busy}>{t('保存资料')}</Button>
      </div>
    </form>
  )
}
