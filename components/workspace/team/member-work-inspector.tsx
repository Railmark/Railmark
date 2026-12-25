'use client'

import { Avatar } from '@heroui/react/avatar'
import { Pencil, X } from 'lucide-react'
import { useEffect, useMemo, useState, type Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { MemberProfile } from './member-work'
import { actorInitials } from './squad-actor-picker'
import { isOpenTask, memberLabel } from './staffing-data'
import { StaffingPanel } from './staffing-panel'
import styles from './team-members.module.scss'

export function MemberWorkInspector({ actor, headingRef, onClose, embedded = false }: {
  actor: TeamActor
  headingRef: Ref<HTMLHeadingElement>
  onClose: () => void
  embedded?: boolean
}) {
  const { activeTeamId, teams, squads } = useTeamStore()
  const data = useWorkspace(s => s.data)
  const isAdmin = isTeamAdminRole(teams.find(item => item.id === activeTeamId)?.role)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    setEditing(false)
  }, [actor.id])

  const metrics = useMemo(() => {
    const openVersions = new Set((data?.versions ?? []).filter(v => v.state === 'open').map(v => v.id))
    const load = (data?.planning?.assignments ?? [])
      .filter(a => a.actorId === actor.id && openVersions.has(a.versionId))
      .reduce((sum, a) => sum + a.percent, 0)
    const openIssues = (data?.requirements ?? []).filter(r =>
      isOpenTask(r) && !r.parentId && (r.assigneeActorId === actor.id || (!r.assigneeActorId && r.assignee === actor.displayName)),
    ).length
    const handoffs = (data?.planning?.handoffs ?? []).filter(h =>
      (h.status === 'product' && h.productActorId === actor.id)
      || ((h.status === 'confirmed' || h.status === 'returned') && h.engineerId === actor.id),
    ).length
    return { load, openIssues, handoffs }
  }, [data, actor.id, actor.displayName])

  const teamNames = squads.filter(s => s.actorIds.includes(actor.id)).map(s => s.name)
  const subtitle = [...actor.jobs ?? [], ...teamNames].join(' · ')

  return (
    <aside aria-label={t('伴随检视')} className={styles.inspectorPane} data-embedded={embedded ? 'true' : undefined}>
      <header className={styles.inspectorHead}>
        <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'} className="size-7 shrink-0">
          <Avatar.Fallback>{actorInitials(actor.displayName)}</Avatar.Fallback>
        </Avatar>
        <h2 ref={headingRef} tabIndex={-1} title={memberLabel(actor)}
          className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground outline-none">
          {memberLabel(actor)}
        </h2>
        {isAdmin && !editing && (
          <Button type="button" size="xs" variant="outline" className="shrink-0 whitespace-nowrap rounded-full"
            onClick={() => setEditing(true)}>
            <Pencil className="size-3" aria-hidden="true" />{t('编辑资料')}
          </Button>
        )}
        <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full"
          aria-label={t('成员目录')} title={t('成员目录')} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </header>

      <ScrollArea className="flex-1 min-h-0" scrollbarSize="thin" viewportProps={{ size: 0, className: styles.inspectorBody }}>
        {subtitle && <p title={subtitle} className="truncate text-xs text-muted">{subtitle}</p>}
        <div className={styles.kpiGrid}>
          <div className={styles.kpiTile}>
            <span className={styles.kpiLabel}>{t('当前负荷')}</span>
            <strong className={styles.kpiValue} data-over={metrics.load > 100 || undefined}>{metrics.load}%</strong>
          </div>
          <div className={styles.kpiTile}>
            <span className={styles.kpiLabel}>{t('负责需求')}</span>
            <strong className={styles.kpiValue}>{metrics.openIssues}</strong>
          </div>
          <div className={styles.kpiTile}>
            <span className={styles.kpiLabel}>{t('待接交接')}</span>
            <strong className={styles.kpiValue}>{metrics.handoffs}</strong>
          </div>
        </div>
        {isAdmin && editing && <MemberProfile actor={actor} onClose={() => setEditing(false)} />}
        <HandoffInbox actorId={actor.id} />
        <div className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">{t('版本投入与待办')}</h3>
          <StaffingPanel actorId={actor.id} />
        </div>
      </ScrollArea>
    </aside>
  )
}
