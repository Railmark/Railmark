'use client'

import { t } from '@/lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { Check, Link2, Trash2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { OptionSelect } from '@/components/ui/option-select'
import { MemberSquadsPopover } from './member-squads-popover'
import { memberLabel } from './staffing-data'
import { actorInitials } from './squad-actor-picker'
import styles from './team-members.module.scss'

const memberRoleOptions = [
  { value: 'member', get label() { return t('成员') } },
  { value: 'admin', get label() { return t('管理员') } },
]

export function MemberDirectoryRow({
  id,
  member,
  index,
  selected = false,
  animate = true,
  loadPercent = 0,
  squads,
  isAdmin,
  isSelf,
  cloud,
  busy,
  updatingRole = false,
  removing,
  copied,
  onOpen,
  onRoleChange,
  onExclusiveInvite,
  onRemove,
}: {
  id: string
  member: TeamActor
  index: number
  selected?: boolean
  animate?: boolean
  loadPercent?: number
  squads: TeamSquad[]
  isAdmin: boolean
  isSelf: boolean
  cloud: boolean
  busy: boolean
  updatingRole?: boolean
  removing: boolean
  copied: boolean
  onOpen: (trigger: HTMLButtonElement) => void
  onRoleChange: (actorId: number, role: 'admin' | 'member') => void
  onExclusiveInvite: (actorId: number) => void
  onRemove: (trigger: HTMLElement | null, member: TeamActor) => void
}) {
  return (
    <div
      role="listitem"
      data-selected={selected ? 'true' : undefined}
      data-animate={animate ? undefined : 'false'}
      style={{ '--rm-stagger': `${Math.min(index * 35, 160)}ms` } as CSSProperties}
      className={styles.memberRow}
    >
      <Button id={id} type="button" variant="ghost" size="xs" className={styles.memberLink}
        aria-current={selected ? 'true' : undefined}
        aria-label={t('查看 {0} 的工作', memberLabel(member))} onClick={event => onOpen(event.currentTarget)}>
        <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="size-7 shrink-0">
          <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
        </Avatar>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-[13px] font-medium text-foreground">{member.displayName}</span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-muted">#{member.id}</span>
            {isSelf && <span className="shrink-0 whitespace-nowrap text-[11px] text-accent-soft-foreground">{t('我')}</span>}
          </span>
          {(member.email || member.jobs?.length) && (
            <span className="block truncate text-[11px] text-muted">{[member.email, ...(member.jobs ?? [])].filter(Boolean).join(' · ')}</span>
          )}
        </span>
      </Button>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {squads.map(sq => (
          <Chip key={sq.id} size="sm" variant="secondary" className={cn(styles.squadChip, 'shrink-0 rounded-full')}>
            <Chip.Label className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
              <span>{sq.name}</span>
            </Chip.Label>
          </Chip>
        ))}
        {isAdmin ? (
          <MemberSquadsPopover member={member} hasSquads={squads.length > 0} />
        ) : !squads.length ? (
          <span className="whitespace-nowrap text-xs text-muted">{t('未编入')}</span>
        ) : null}
      </div>

      <div className={styles.loadCell} aria-label={t('当前总负荷 {0}%', loadPercent)}>
        <span className={styles.loadTrack} aria-hidden="true">
          <span className={styles.loadFill} data-over={loadPercent > 100 || undefined}
            style={{ width: `${Math.min(100, loadPercent)}%` }} />
        </span>
        <span className={styles.loadText} data-over={loadPercent > 100 || undefined} data-zero={loadPercent === 0 || undefined}>
          {loadPercent}%
        </span>
      </div>

      <div className={styles.memberMetaMobile}>
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted">
          <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', member.userId ? 'bg-success' : cloud ? 'bg-warning' : 'bg-muted/50')} />
          {member.userId ? t('已绑定') : cloud ? t('占位待认领') : t('本地占位')}
        </span>

        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="shrink-0">
            {member.role === 'owner' ? (
              <span className="whitespace-nowrap text-xs font-medium text-accent-soft-foreground">{ROLE_LABELS.owner}</span>
            ) : isAdmin && member.userId ? (
              <OptionSelect
                aria-label={t('调整 {0} 权限', member.displayName)}
                className={styles.roleSelect}
                disabled={updatingRole || removing}
                value={member.role ?? 'member'}
                options={memberRoleOptions}
                onChange={v => onRoleChange(member.id, v as 'admin' | 'member')}
              />
            ) : (
              <span className="whitespace-nowrap text-xs text-muted">{ROLE_LABELS[member.role ?? 'member']}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1">
            {isAdmin && cloud && !member.userId && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                className="min-w-22 shrink-0 whitespace-nowrap rounded-full"
                onClick={() => onExclusiveInvite(member.id)}
              >
                {copied
                  ? <Check aria-hidden="true" className={cn(styles.copyIconPop, 'size-3 text-success')} />
                  : <Link2 aria-hidden="true" className="size-3" />}
                {copied ? t('已复制') : t('专属邀请')}
              </Button>
            )}
            {isAdmin && member.role !== 'owner' && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={removing}
                data-busy={removing ? 'true' : undefined}
                aria-label={t('移除 {0}', member.displayName)}
                className={cn(styles.rowDangerAction, 'shrink-0 rounded-full text-muted hover:text-danger')}
                onClick={event => onRemove(event.currentTarget, member)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
