'use client'

import { Check, Copy, Link2, X } from 'lucide-react'
import type { RefObject } from 'react'
import type { TeamInvite, TeamSquad } from '@/lib/cloud/types'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { BotAnchoredPopover } from './bot-anchored-popover'
import styles from './team-island.module.scss'

export function MemberInvitesPopover({
  open,
  anchor,
  invites,
  squads,
  copiedKey,
  onCopy,
  onClose,
}: {
  open: boolean
  anchor: RefObject<HTMLElement | null>
  invites: TeamInvite[]
  squads: TeamSquad[]
  copiedKey?: string
  onCopy: (token: string, key: string) => void
  onClose: () => void
}) {
  return (
    <BotAnchoredPopover
      open={open}
      anchor={anchor}
      placement="bottom end"
      onClose={onClose}
      label={t('待接受邀请')}
      className="w-[340px] max-w-[92vw] p-3"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Link2 className="size-3.5 text-accent" aria-hidden="true" />
          <span className="text-xs font-semibold text-foreground">{t('有效邀请链接')}</span>
          <span className="font-mono text-[11px] tabular-nums text-muted">({invites.length})</span>
        </div>
        <Button type="button" size="icon-xs" variant="ghost" className="rounded-full" aria-label={t('关闭')} onClick={onClose}>
          <X className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {!invites.length ? (
        <p className="py-3 text-center text-xs text-muted">{t('暂无待接受的邀请链接')}</p>
      ) : (
        <ScrollArea className="max-h-64" scrollbarSize="thin" viewportProps={{ size: 0 }}>
          <ul className="divide-y divide-[var(--table-cell-divider)]">
            {invites.map(inv => {
              const key = `inv:${inv.id}`
              const copied = copiedKey === key
              const targetSquads = squads.filter(s => inv.targetSquadIds?.includes(s.id))
              return (
                <li key={inv.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="truncate font-medium text-foreground">
                        {inv.targetName ? t('认领占位：{0}', inv.targetName) : t('加入角色：{0}', ROLE_LABELS[inv.role])}
                      </span>
                      {targetSquads.map(sq => (
                        <span key={sq.id} className={styles.prefixPill}>{sq.issuePrefix}</span>
                      ))}
                    </div>
                    <p className="truncate font-mono text-[11px] text-muted">?invite={inv.token}</p>
                  </div>
                  <Button type="button" size="xs" variant="secondary" className="shrink-0 whitespace-nowrap rounded-full"
                    onClick={() => onCopy(inv.token, key)}>
                    {copied ? <Check aria-hidden="true" className="size-3 text-success" /> : <Copy aria-hidden="true" className="size-3" />}
                    <span>{copied ? t('已复制') : t('复制链接')}</span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </ScrollArea>
      )}
    </BotAnchoredPopover>
  )
}
