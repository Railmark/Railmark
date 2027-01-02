'use client'

import { Avatar } from '@heroui/react/avatar'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import { BotAnchoredPopover } from './bot-anchored-popover'
import { MyWorkSchedule } from './my-work-schedule'
import { actorInitials } from './squad-actor-picker'
import styles from './my-work.module.scss'

export function MyWorkCapacityPopover({
  data,
  actor,
  isAdmin,
  totalPercent,
  overloaded,
  loadBreakdown,
  pendingCount,
  activeCount,
  joinedSquads,
  onOpenSquad,
}: {
  data: Workspace
  actor: TeamActor
  isAdmin: boolean
  totalPercent: number
  overloaded: boolean
  loadBreakdown: string
  pendingCount: number
  activeCount: number
  joinedSquads: TeamSquad[]
  onOpenSquad: (id: number) => void
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [editingSchedule, setEditingSchedule] = useState(false)

  const jobs = (actor as TeamActor & { jobs?: string[] }).jobs
  const profileSub = [ROLE_LABELS[actor.role ?? 'member'], ...(jobs ?? [])].filter(Boolean).join(' · ')

  return (
    <>
      <Tip content={loadBreakdown || undefined} disabled={!loadBreakdown}><button
        ref={triggerRef}
        type="button"
        className={styles.capTrigger}
        data-over={overloaded || undefined}
        data-open={open || undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(prev => !prev)}
      >
        <span className={styles.capDot} data-over={overloaded || undefined} aria-hidden="true" />
        <span className={styles.capName}>{actor.displayName}</span>
        <span className={styles.capLabel}>{t('负荷')}</span>
        <strong className={styles.capPct}>{totalPercent}%</strong>
        <ChevronDown className={styles.capChevron} size={12} aria-hidden="true" />
        <span className="sr-only">{t('当前总负荷 {0}%', totalPercent)}</span>
      </button></Tip>

      <BotAnchoredPopover
        open={open}
        anchor={triggerRef}
        placement="bottom end"
        label={t('个人负荷与排期')}
        className={styles.capacityPopover}
        onClose={() => { if (!editingSchedule) setOpen(false) }}
      >
        <div className={styles.capPopoverBody}>
          <div className={styles.profileRow}>
            <Avatar size="md" variant="soft" color={actor.userId ? 'accent' : 'default'} className="shrink-0">
              <Avatar.Fallback>{actorInitials(actor.displayName)}</Avatar.Fallback>
            </Avatar>
            <div className={styles.profileInfo}>
              <OverflowTip as="div" className={styles.profileName}>{actor.displayName}</OverflowTip>
              <OverflowTip as="div" className={styles.profileMeta}>{profileSub}</OverflowTip>
            </div>
          </div>

          <div className={styles.kpiRow}>
            <Tip content={loadBreakdown || undefined} disabled={!loadBreakdown}><div className={styles.kpiPill} data-over={overloaded || undefined}>
              <span className={styles.kpiLabel}>{t('并发负荷')}</span>
              <strong className={styles.kpiVal} data-over={overloaded || undefined}>{totalPercent}%</strong>
            </div></Tip>
            <div className={styles.kpiPill}>
              <span className={styles.kpiLabel}>{t('待我处理')}</span>
              <strong className={styles.kpiVal}>{pendingCount}</strong>
            </div>
            <div className={styles.kpiPill}>
              <span className={styles.kpiLabel}>{t('进行中')}</span>
              <strong className={styles.kpiVal}>{activeCount}</strong>
            </div>
          </div>

          <div className={styles.capSection}>
            <MyWorkSchedule
              compact
              data={data}
              actor={actor}
              isAdmin={isAdmin}
              onEditingChange={setEditingSchedule}
            />
          </div>

          {joinedSquads.length > 0 ? (
            <div className={styles.capSection}>
              <div className={styles.sectionHead}>
                <h3>{t('所属小团队')}</h3>
                <span className={styles.countChip}>{joinedSquads.length}</span>
              </div>
              <div className={styles.squadPills}>
                {joinedSquads.map(sq => (
                  <button
                    key={sq.id}
                    type="button"
                    className={styles.squadPill}
                    onClick={() => {
                      setOpen(false)
                      onOpenSquad(sq.id)
                    }}
                  >
                    <span className={styles.squadPrefix}>{sq.issuePrefix}</span>
                    <span>{sq.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </BotAnchoredPopover>
    </>
  )
}
