'use client'

import { t } from '../../../lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { Chip } from '@heroui/react/chip'
import { Check, Link2, Trash2 } from 'lucide-react'
import type { CSSProperties } from 'react'
import { ROLE_LABELS } from '../../../lib/cloud/workflow-templates'
import type { TeamActor, TeamSquad } from '../../../lib/cloud/types'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { OptionSelect } from '../../ui/option-select'
import { MemberSquadsPopover } from './member-squads-popover'
import { memberLabel } from './staffing-data'
import { actorInitials } from './squad-actor-picker'
import styles from './team-members.module.scss'

const memberRoleOptions = [
  { value: 'member', label: t('成员') },
  { value: 'admin', label: t('管理员') },
]

export function MemberDirectoryRow({
  member,
  index,
  animate = true,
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
  member: TeamActor
  index: number
  animate?: boolean
  squads: TeamSquad[]
  isAdmin: boolean
  isSelf: boolean
  cloud: boolean
  busy: boolean
  updatingRole?: boolean
  removing: boolean
  copied: boolean
  onOpen: () => void
  onRoleChange: (actorId: number, role: 'admin' | 'member') => void
  onExclusiveInvite: (actorId: number) => void
  onRemove: (trigger: HTMLElement | null, member: TeamActor) => void
}) {
  return (
    <div
      role="listitem"
      data-animate={animate ? undefined : 'false'}
      style={{ '--rm-stagger': `${Math.min(index * 35, 160)}ms` } as CSSProperties}
      className={styles.memberRow}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar size="sm" variant="soft" color={member.userId ? 'accent' : 'default'} className="shrink-0">
          <Avatar.Fallback>{actorInitials(member.displayName)}</Avatar.Fallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button type="button" variant="ghost" size="xs" className="-ms-2 min-w-0 px-2"
              aria-label={t('查看 {0} 的工作', memberLabel(member))} onClick={onOpen}>
              <span className="truncate text-sm font-medium text-foreground">{member.displayName}</span>
              <span className="shrink-0 font-mono text-xs text-muted">#{member.id}</span>
            </Button>
            {isSelf && (
              <Chip size="sm" variant="soft" color="accent" className="shrink-0">
                <Chip.Label>{t('我')}</Chip.Label>
              </Chip>
            )}
          </div>
          {(member.email || member.jobs?.length) && (
            <p className="truncate text-xs text-muted">{[member.email, ...(member.jobs ?? [])].filter(Boolean).join(' · ')}</p>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {squads.map(sq => (
          <Chip key={sq.id} size="sm" variant="secondary" className={styles.squadChip}>
            <Chip.Label className="inline-flex items-center gap-1">
              <span className="font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
              <span>{sq.name}</span>
            </Chip.Label>
          </Chip>
        ))}
        {isAdmin ? (
          <MemberSquadsPopover member={member} hasSquads={squads.length > 0} />
        ) : !squads.length ? (
          <span className="text-xs text-muted">{t('未编入')}</span>
        ) : null}
      </div>

      <div className={styles.memberMetaMobile}>
        <Chip size="sm" variant="secondary" className="w-fit shrink-0">
          <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', member.userId ? 'bg-success' : 'bg-warning')} />
          <Chip.Label>{member.userId ? t('已绑定') : cloud ? t('占位待认领') : t('本地占位')}</Chip.Label>
        </Chip>

        <div className="flex items-center justify-between gap-2">
          <div className="shrink-0">
            {member.role === 'owner' ? (
              <Chip size="sm" variant="soft" color="accent"><Chip.Label>{ROLE_LABELS.owner}</Chip.Label></Chip>
            ) : isAdmin && member.userId ? (
              <OptionSelect
                aria-label={t('调整 {0} 权限', member.displayName)}
                className="w-24"
                disabled={updatingRole || removing}
                value={member.role ?? 'member'}
                options={memberRoleOptions}
                onChange={v => onRoleChange(member.id, v as 'admin' | 'member')}
              />
            ) : (
              <Chip size="sm" variant="secondary"><Chip.Label>{ROLE_LABELS[member.role ?? 'member']}</Chip.Label></Chip>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1">
            {isAdmin && cloud && !member.userId && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy}
                className="min-w-22"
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
                size="icon-sm"
                variant="ghost"
                disabled={removing}
                data-busy={removing ? 'true' : undefined}
                aria-label={t('移除 {0}', member.displayName)}
                className={cn(styles.rowDangerAction, 'text-muted hover:text-danger')}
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
