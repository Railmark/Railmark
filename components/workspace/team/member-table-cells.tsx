'use client'

import { Avatar } from '@heroui/react/avatar'
import { Check, Link2, Trash2 } from 'lucide-react'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { OverflowTip, Tip } from '@/components/ui/tip'
import { buildVersionSegments, type MemberRequirementGroup } from './member-types'
import { actorInitials } from './squad-actor-picker'
import type { ActorWorkload } from './workload-utils'
import roster from './member-island.module.scss'
import styles from './team-island.module.scss'

const ROLE_OPTIONS = [
  { value: 'member', get label() { return t('成员') } },
  { value: 'admin', get label() { return t('管理员') } },
]

export function MemberIdentityCell({
  member,
  isNamesake,
  isSelf,
}: {
  member: TeamActor
  isNamesake: boolean
  isSelf: boolean
}) {
  const subtitle = [...member.jobs ?? [], member.email].filter(Boolean).join(' · ') || `#${member.id}`
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className={roster.avatarWrap}>
        <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-7 shrink-0">
          <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
        </Avatar>
        <span className={roster.avatarDot} data-bound={Boolean(member.userId) || undefined} aria-hidden="true" />
      </span>
      <div className={styles.cellStack}>
        <div className={styles.cellTitleRow}>
          <OverflowTip className={styles.cellTitle}>{member.displayName}</OverflowTip>
          {isNamesake && <span className="shrink-0 whitespace-nowrap font-mono text-[10.5px] text-muted">· #{member.id}</span>}
          {isSelf && !member.displayName.startsWith(t('我')) && <span className={styles.prefixPill}>{t('我')}</span>}
        </div>
        <OverflowTip className={styles.cellSub}>{subtitle}</OverflowTip>
      </div>
    </div>
  )
}

export function MemberSquadsCell({ squads }: { squads: TeamSquad[] }) {
  return (
    <Tip content={squads.map(sq => sq.name).join(' · ') || undefined} disabled={!squads.length}><div className={roster.squads}>
      {squads.slice(0, 2).map(sq => <span key={sq.id} className={styles.prefixPill}>{sq.issuePrefix}</span>)}
      {squads.length > 2 && <span className="shrink-0 whitespace-nowrap text-[11px] text-muted">+{squads.length - 2}</span>}
      {squads.length === 0 && <span className={styles.emptyCell}>—</span>}
    </div></Tip>
  )
}

export function MemberWorkCell({ count, groups }: { count: number; groups: MemberRequirementGroup[] }) {
  if (!count) return <span className={styles.emptyCell}>—</span>
  return (
    <div className={styles.cellStack}>
      <span className="whitespace-nowrap text-xs font-medium tabular-nums text-foreground">{t('{0} 条在途', count)}</span>
      <Tip content={groups.map(g => `${g.label} ${g.items.length}`).join(' · ')} disabled={!groups.length}><div className={roster.dirSummary}>
        {groups.slice(0, 2).map(g => (
          <span key={g.key} className={roster.dirChip}>
            <span className="size-1.5 shrink-0 rounded-full" style={{ background: g.color }} aria-hidden="true" />
            <span className="truncate">{g.label}</span>
            <span className="shrink-0 font-mono tabular-nums">{g.items.length}</span>
          </span>
        ))}
        {groups.length > 2 && <span className="shrink-0 whitespace-nowrap text-[10.5px] text-muted">+{groups.length - 2}</span>}
      </div></Tip>
    </div>
  )
}

export function MemberLoadCell({ workload, load, openCount }: { workload?: ActorWorkload; load: number; openCount: number }) {
  if (openCount > 0 && load === 0) return <span className={`${styles.statusPill} ${roster.unscheduled}`} data-tone="warn">{t('有需求未排期')}</span>
  const segments = buildVersionSegments(workload)
  return (
    <Tip content={workload?.breakdown || undefined} disabled={!workload?.breakdown}><div className={roster.load}>
      <span className={roster.stackedTrack} aria-hidden="true">
        {segments.map(seg => (
          <span key={seg.id} className={roster.stackedSeg} style={{ width: `${seg.widthPct}%`, background: seg.color }} />
        ))}
      </span>
      <span className={styles.loadNum} data-over={load > 100 || undefined}>{load}%</span>
    </div></Tip>
  )
}

export function MemberAccountCell({
  member, cloud, isAdmin, busy, copiedKey, onExclusiveInvite,
}: {
  member: TeamActor; cloud: boolean; isAdmin: boolean; busy: boolean; copiedKey?: string; onExclusiveInvite: (id: number) => void
}) {
  return (
    <div className={roster.account}>
      <span className={styles.statusPill} data-tone={member.userId ? 'ok' : 'warn'}>
        {member.userId ? t('已绑定') : cloud ? t('待认领') : t('本地占位')}
      </span>
      {cloud && !member.userId && isAdmin && (
        <Button type="button" size="xs" variant="ghost" className="h-6 shrink-0 whitespace-nowrap rounded-full px-2 text-[11px]" disabled={busy}
          onClick={e => { e.stopPropagation(); onExclusiveInvite(member.id) }}>
          {copiedKey === `claim:${member.id}` ? <Check className="size-3 shrink-0" /> : <Link2 className="size-3 shrink-0" />}
          <span>{copiedKey === `claim:${member.id}` ? t('已复制') : t('专属邀请')}</span>
        </Button>
      )}
    </div>
  )
}

export function MemberRoleCell({
  member, isAdmin, updatingRoleId, onRoleChange, onRemove,
}: {
  member: TeamActor
  isAdmin: boolean
  updatingRoleId?: number
  onRoleChange: (id: number, role: 'admin' | 'member') => void
  onRemove: (trigger: HTMLElement, member: TeamActor) => void
}) {
  return (
    <div className={roster.role} onClick={e => e.stopPropagation()}>
      {isAdmin && member.role !== 'owner' ? (
        <OptionSelect aria-label={t('调整 {0} 空间权限', member.displayName)} className={styles.filterPill}
          disabled={updatingRoleId !== undefined}
          value={member.role === 'admin' ? 'admin' : 'member'} options={ROLE_OPTIONS}
          onChange={val => onRoleChange(member.id, val === 'admin' ? 'admin' : 'member')} />
      ) : (
        <span className={styles.statusPill} data-tone={member.role === 'owner' ? 'accent' : undefined}>
          {member.role === 'owner' ? t('所有者') : member.role === 'admin' ? t('管理员') : t('成员')}
        </span>
      )}
      {isAdmin && member.role !== 'owner' && (
        <Button type="button" size="icon-xs" variant="ghost" className="shrink-0 rounded-full text-muted hover:text-danger"
          aria-label={t('移除 {0}', member.displayName)} onClick={e => onRemove(e.currentTarget, member)}>
          <Trash2 className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
