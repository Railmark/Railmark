'use client'

import { Avatar } from '@heroui/react/avatar'
import { Pencil, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Assignment } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { FloatingInspectorTray } from '../shared/floating-island-tray'
import { HandoffInbox } from '../requirement/handoff-inbox'
import { AssignmentEditor } from './assignment-editor'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { MemberLoadSection, MemberWorkSection } from './member-dossier-sections'
import { MemberSquadsPopover } from './member-squads-popover'
import { getMemberOpenRequirements } from './member-types'
import { MemberProfile } from './member-work'
import { actorInitials } from './squad-actor-picker'
import { memberLabel } from './staffing-data'
import type { ActorWorkload } from './workload-utils'
import roster from './member-island.module.scss'
import styles from './team-island.module.scss'

export function MemberWorkInspector({
  actor,
  namesakes,
  workload,
  headingRef,
  onClose,
  onRemove,
}: {
  actor: TeamActor
  namesakes: Set<string>
  workload?: ActorWorkload
  headingRef: Ref<HTMLHeadingElement>
  onClose: () => void
  onRemove?: (trigger: HTMLElement, member: TeamActor) => void
}) {
  const { activeTeamId, teams, squads, actors } = useTeamStore()
  const data = useWorkspace(s => s.data)
  const isAdmin = isTeamAdminRole(teams.find(item => item.id === activeTeamId)?.role)
  const [editingProfile, setEditingProfile] = useState(false)
  const [editingAssignment, setEditingAssignment] = useState<Assignment>()
  const profileTriggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setEditingProfile(false)
    setEditingAssignment(undefined)
  }, [actor.id])

  const openReqs = useMemo(() => getMemberOpenRequirements(data, actor), [data, actor])
  const memberSquads = useMemo(() => squads.filter(s => s.actorIds.includes(actor.id)), [squads, actor.id])
  const displayHeading = namesakes.has(actor.displayName) ? memberLabel(actor) : actor.displayName

  const trayHeader = (
    <div className={styles.inspectorHead}>
      <div className={styles.inspectorTitleGroup}>
        <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'} className="size-7 shrink-0">
          <Avatar.Fallback>{actorInitials(actor.displayName)}</Avatar.Fallback>
        </Avatar>
        <Tip content={memberLabel(actor)}><h2 ref={headingRef} tabIndex={-1}
          className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground outline-none">
          {displayHeading}
        </h2></Tip>
      </div>
      <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
        {isAdmin && (
          <Button ref={profileTriggerRef} type="button" size="xs" variant="ghost"
            aria-haspopup="dialog" aria-expanded={editingProfile}
            className="h-6.5 shrink-0 whitespace-nowrap rounded-full bg-[var(--surface)] px-2 text-[11px] text-foreground shadow-xs"
            onClick={() => setEditingProfile(prev => !prev)}>
            <Pencil className="size-3 shrink-0" aria-hidden="true" />
            <span>{t('编辑资料')}</span>
          </Button>
        )}
        {isAdmin && actor.role !== 'owner' && onRemove && (
          <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full text-muted hover:text-danger"
            aria-label={t('移除 {0}', actor.displayName)} title={t('移除 {0}', actor.displayName)}
            onClick={e => onRemove(e.currentTarget, actor)}>
            <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
          </Button>
        )}
        <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full"
          aria-label={t('成员目录')} title={t('成员目录')} onClick={onClose}>
          <X className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      </div>
    </div>
  )

  return (
    <>
      <FloatingInspectorTray ariaLabel={t('成员检视')} className={roster.inspector} flush fillHeight={false} header={trayHeader}>
        <MemberLoadSection
          actor={actor}
          actors={actors}
          data={data}
          workload={workload}
          openReqCount={openReqs.length}
          editable={isAdmin}
          onEditAssignment={setEditingAssignment}
        />

        <section className={styles.inspectorSection} aria-label={t('所属小团队')}>
          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
            <span className="text-[11px] font-semibold text-muted">{t('所属小团队')}</span>
            {isAdmin && <MemberSquadsPopover member={actor} hasSquads={memberSquads.length > 0} />}
          </div>
          {memberSquads.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {memberSquads.map(sq => (
                <span key={sq.id} className={styles.prefixPill}>{sq.issuePrefix} · {sq.name}</span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted">{t('未加入小团队')}</p>
          )}
        </section>

        <section className={styles.inspectorSection} aria-label={t('待处理交接')}>
          <HandoffInbox actorId={actor.id} />
        </section>

        <MemberWorkSection reqs={openReqs} data={data} />
      </FloatingInspectorTray>

      {isAdmin && (
        <BotAnchoredPopover
          open={editingProfile}
          anchor={profileTriggerRef}
          placement="bottom end"
          onClose={() => setEditingProfile(false)}
          label={t('编辑资料')}
          className="w-[320px] max-w-[92vw] p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">{t('编辑资料')}</span>
            <Button type="button" size="icon-xs" variant="ghost" className="rounded-full"
              aria-label={t('关闭')} onClick={() => setEditingProfile(false)}>
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <MemberProfile key={actor.id} actor={actor} compact onClose={() => setEditingProfile(false)} />
        </BotAnchoredPopover>
      )}

      {editingAssignment && isAdmin && data && (
        <AssignmentEditor initial={editingAssignment} data={data} onClose={() => setEditingAssignment(undefined)} />
      )}
    </>
  )
}
