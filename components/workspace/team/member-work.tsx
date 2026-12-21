'use client'

import { t } from '../../../lib/i18n'
import { ArrowLeft, Pencil } from 'lucide-react'
import { useState } from 'react'
import type { Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamActor } from '../../../lib/cloud/types'
import { useWorkspace } from '../../../lib/workspace-store'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '../../ui/button'
import { ErrorLine, Field } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { memberLabel } from './staffing-data'
import { StaffingPanel } from './staffing-panel'
import { useStaffingWrite } from './use-staffing-write'

function MemberProfile({ actor, onClose }: { actor: TeamActor, onClose: () => void }) {
  const revision = useWorkspace(s => s.data?.planning?.revision ?? 0)
  const { busy, save, error, changed, review } = useStaffingWrite(revision, onClose)
  const [name, setName] = useState(actor.displayName)
  const [roles, setRoles] = useState(actor.jobs?.join('、') ?? '')
  const jobs = [...new Set(roles.split(/[,、，]/).map(s => s.trim()).filter(Boolean))]

  return (
    <form data-workspace-dirty={name !== actor.displayName || roles !== (actor.jobs?.join('、') ?? '')} className="max-w-2xl space-y-3 border-b border-separator pb-3" onSubmit={e => {
      e.preventDefault()
      if (name.trim()) void save({ kind: 'profile', actorId: actor.id, displayName: name.trim(), jobs })
    }}>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Field id="staff-name" label={t('成员姓名')} required>
          <Input id="staff-name" autoFocus value={name} required onChange={e => setName(e.target.value)} />
        </Field>
        <Field id="staff-jobs" label={t('岗位')} description={t('多个岗位用顿号或逗号分隔，不改变团队权限。')}>
          <Input id="staff-jobs" value={roles} placeholder={t('研发、测试')} onChange={e => setRoles(e.target.value)} />
        </Field>
      </fieldset>
      {changed && <div role="alert" className="text-xs">
        {t('当前资料为')} {memberLabel(actor)} · {actor.jobs?.join('、') || t('未设置岗位')}。
        <Button type="button" variant="outline" size="xs" onClick={review}>{t('继续编辑草稿')}</Button>
      </div>}
      <ErrorLine message={error} />
      {error && !changed && <ReloadPlanning />}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!name.trim() || busy || changed} isPending={busy}>{t('保存资料')}</Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>{t('取消')}</Button>
      </div>
    </form>
  )
}

export function MemberWork({ actor, headingRef, onBack }: {
  actor?: TeamActor, headingRef: Ref<HTMLHeadingElement>, onBack: () => void
}) {
  const { activeTeamId, teams, squads } = useTeamStore()
  const isAdmin = isTeamAdminRole(teams.find(t => t.id === activeTeamId)?.role)
  const [editing, setEditing] = useState(false)
  const teamNames = actor && squads.filter(s => s.actorIds.includes(actor.id)).map(s => s.name)

  return (
    <section className="rm-enter space-y-4">
      <header className="flex flex-wrap items-center gap-2 border-b border-separator pb-2">
        <Button type="button" size="xs" variant="ghost" onClick={onBack}><ArrowLeft />{t('成员目录')}</Button>
        <h1 ref={headingRef} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold wrap-anywhere">
          {actor ? memberLabel(actor) : t('人员与版本')}
        </h1>
        {actor && <p className="text-xs wrap-anywhere text-muted">{[...actor.jobs ?? [], ...teamNames ?? []].join(' · ')}</p>}
        {actor && isAdmin && !editing && (
          <Button type="button" size="xs" variant="outline" className="ms-auto" onClick={() => setEditing(true)}>
            <Pencil />{t('编辑资料')}
          </Button>
        )}
      </header>
      {actor && isAdmin && editing && <MemberProfile actor={actor} onClose={() => setEditing(false)} />}
      {actor && <HandoffInbox actorId={actor.id} />}
      {actor && <h2 className="text-sm font-medium">{t('版本投入与待办')}</h2>}
      <StaffingPanel actorId={actor?.id} />
    </section>
  )
}
