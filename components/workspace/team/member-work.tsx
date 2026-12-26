'use client'

import { t } from '@/lib/i18n'
import { ArrowLeft, Pencil } from 'lucide-react'
import { useState } from 'react'
import type { Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { useWorkspace } from '@/lib/workspace-store'
import { ReloadPlanning } from '../direction/reload-planning'
import { Button } from '@/components/ui/button'
import { ErrorLine, Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { memberLabel } from './staffing-data'
import { StaffingPanel } from './staffing-panel'
import { useStaffingWrite } from './use-staffing-write'
import styles from './team-members.module.scss'

export function MemberProfile({ actor, onClose }: { actor: TeamActor, onClose: () => void }) {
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
        <Button type="submit" size="sm" className="rounded-full" disabled={!name.trim() || busy || changed} isPending={busy}>{t('保存资料')}</Button>
        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} onClick={onClose}>{t('取消')}</Button>
      </div>
    </form>
  )
}

export function MemberWork({ actor, headingRef, onBack }: {
  actor?: TeamActor, headingRef: Ref<HTMLHeadingElement>, onBack: () => void
}) {
  const { activeTeamId, teams, squads } = useTeamStore()
  const isAdmin = isTeamAdminRole(teams.find(item => item.id === activeTeamId)?.role)
  const [editing, setEditing] = useState(false)
  const teamNames = actor && squads.filter(s => s.actorIds.includes(actor.id)).map(s => s.name)

  return (
    <section className={styles.staffingShell}>
      <div className={styles.ledgerWell}>
        <header className={styles.wellTopBar}>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button type="button" size="xs" variant="ghost" className="shrink-0 whitespace-nowrap rounded-full" onClick={onBack}>
              <ArrowLeft className="size-3.5" aria-hidden="true" />{t('成员目录')}
            </Button>
            <h1 ref={headingRef} tabIndex={-1} className="min-w-0 truncate text-[13.5px] font-semibold text-foreground outline-none">
              {actor ? memberLabel(actor) : t('人员与版本')}
            </h1>
            {actor && (
              <p className="min-w-0 truncate text-xs text-muted">{[...actor.jobs ?? [], ...teamNames ?? []].join(' · ')}</p>
            )}
          </div>
          {actor && isAdmin && !editing && (
            <Button type="button" size="xs" variant="outline" className="shrink-0 whitespace-nowrap rounded-full" onClick={() => setEditing(true)}>
              <Pencil className="size-3" aria-hidden="true" />{t('编辑资料')}
            </Button>
          )}
        </header>
        <ScrollArea className="min-h-0 flex-1" scrollbarSize="thin" viewportProps={{ size: 0, className: 'p-4' }}>
          <div className="space-y-4">
            {actor && isAdmin && editing && <MemberProfile actor={actor} onClose={() => setEditing(false)} />}
            {actor && <HandoffInbox actorId={actor.id} />}
            {actor && <h2 className="text-sm font-medium">{t('版本投入与待办')}</h2>}
            <StaffingPanel actorId={actor?.id} />
          </div>
        </ScrollArea>
      </div>
    </section>
  )
}
