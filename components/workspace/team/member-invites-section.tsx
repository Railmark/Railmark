'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Check, ChevronUp, Copy, Link2 } from 'lucide-react'
import { ROLE_LABELS } from '@/lib/cloud/workflow-templates'
import type { TeamInvite, TeamSquad } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ItemGroup } from '@/components/ui/item'
import { ScrollArea } from '@/components/ui/scroll-area'
import styles from './team-members.module.scss'
import motionStyles from './team-motion.module.scss'

export function MemberInvitesSection({
  invites,
  squads,
  open,
  copiedKey,
  onToggle,
  onCopy,
}: {
  invites: TeamInvite[]
  squads: TeamSquad[]
  open: boolean
  copiedKey?: string
  onToggle: () => void
  onCopy: (token: string, key: string) => void
}) {
  if (!invites.length) return null
  const latest = invites[0]
  const latestKey = `inv:${latest.id}`
  const latestCopied = copiedKey === latestKey

  return (
    <section aria-label={t('有效邀请链接')} className={styles.b1InvitesWrap}>
      <div
        id="member-invites-region"
        data-open={open}
        aria-hidden={!open}
        inert={!open}
        className={motionStyles.collapseRegion}
      >
        <div className={motionStyles.collapseInner}>
          <ScrollArea className={styles.b1DrawerList} scrollbarSize="thin" viewportProps={{ size: 0 }}>
            <ItemGroup className="gap-0 divide-y divide-border/70">
              {invites.map(inv => {
                const key = `inv:${inv.id}`
                const copied = copiedKey === key
                const targetSquads = squads.filter(s => inv.targetSquadIds?.includes(s.id))
                return (
                  <div
                    role="listitem"
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs transition-colors hover:bg-default/30"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="whitespace-nowrap font-medium text-foreground">
                          {inv.targetName ? t('认领占位：{0}', inv.targetName) : t('加入角色：{0}', ROLE_LABELS[inv.role])}
                        </span>
                        {targetSquads.map(sq => (
                          <Chip key={sq.id} size="sm" variant="secondary" className="shrink-0 rounded-full">
                            <Chip.Label className="inline-flex items-center gap-1 whitespace-nowrap">
                              <span className="font-mono text-[11px] text-muted">{sq.issuePrefix}</span>
                              <span>{sq.name}</span>
                            </Chip.Label>
                          </Chip>
                        ))}
                      </div>
                      <p className="truncate font-mono text-[11px] text-muted">?invite={inv.token}</p>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      className="min-w-22 shrink-0 whitespace-nowrap rounded-full"
                      onClick={() => onCopy(inv.token, key)}
                    >
                      {copied
                        ? <Check aria-hidden="true" className={cn(styles.copyIconPop, 'size-3 text-success')} />
                        : <Copy aria-hidden="true" className="size-3" />}
                      {copied ? t('已复制') : t('复制链接')}
                    </Button>
                  </div>
                )
              })}
            </ItemGroup>
          </ScrollArea>
        </div>
      </div>

      <div className={styles.b1FootBar}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-expanded={open}
            aria-controls="member-invites-region"
            className="shrink-0 whitespace-nowrap rounded-full text-xs text-muted hover:text-foreground"
            onClick={onToggle}
          >
            <Link2 aria-hidden="true" className="size-3.5" />
            <span>{t('有效邀请链接')}</span>
            <span className="font-mono tabular-nums">({invites.length})</span>
            <ChevronUp aria-hidden="true" className={cn('rm-chevron size-3.5 transition-transform', open && 'rotate-180')} />
          </Button>
          <span className="min-w-0 truncate font-mono text-[11px] text-muted">?invite={latest.token}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="shrink-0 whitespace-nowrap rounded-full"
            onClick={() => onCopy(latest.token, latestKey)}
          >
            {latestCopied
              ? <Check aria-hidden="true" className={cn(styles.copyIconPop, 'size-3 text-success')} />
              : <Copy aria-hidden="true" className="size-3" />}
            {latestCopied ? t('已复制') : t('复制最新')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="shrink-0 whitespace-nowrap rounded-full text-xs text-muted hover:text-foreground"
            onClick={onToggle}
          >
            {open ? t('收起') : t('展开全部')}
          </Button>
        </div>
      </div>
    </section>
  )
}
