'use client'

import { t } from '../../../lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ArrowRight, Bot, GitFork, Pencil, Trash2, Users } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { TeamActor, TeamSquad, TeamWorkflow } from '../../../lib/cloud/types'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import { Separator } from '../../ui/separator'
import { BotEngineIcon } from './bot-engine-avatar'
import { actorInitials } from './squad-actor-picker'
import { SquadActorPopover } from './squad-actor-popover'
import styles from './team-squads.module.scss'

export function SquadCard({
  squad,
  index,
  squadHumans,
  squadBots,
  workflow,
  myActorId,
  isAdmin,
  removing,
  onEdit,
  onRemove,
  onOpenWorkflow,
}: {
  squad: TeamSquad
  index: number
  squadHumans: TeamActor[]
  squadBots: TeamActor[]
  workflow?: TeamWorkflow
  myActorId?: number
  isAdmin: boolean
  removing: boolean
  onEdit: (trigger: HTMLElement | null, squad: TeamSquad) => void
  onRemove: (trigger: HTMLElement | null, squad: TeamSquad) => void
  onOpenWorkflow: () => void
}) {
  return (
    <Card
      variant="default"
      style={{ '--rm-stagger': `${Math.min(index * 45, 180)}ms` } as CSSProperties}
      className={cn(styles.squadCard, 'min-w-0 justify-between gap-3.5 overflow-hidden border p-4')}
    >
      <div className="min-w-0 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex min-w-0 items-center gap-2">
              <Chip size="sm" variant="secondary">
                <Chip.Label className="font-mono font-medium">{squad.issuePrefix}</Chip.Label>
              </Chip>
              <h2 className="truncate text-sm font-semibold">{squad.name}</h2>
            </div>
            {squad.description && (
              <p className="line-clamp-2 text-xs leading-relaxed text-muted">{squad.description}</p>
            )}
          </div>
          {isAdmin && (
            <div className={styles.cardActions} data-busy={removing ? 'true' : undefined}>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={t('编辑 {0}', squad.name)}
                className="h-7 px-2 text-xs"
                onClick={event => onEdit(event.currentTarget, squad)}
              >
                <Pencil aria-hidden="true" className="size-3" />{t('编辑')}
              </Button>
              <Separator orientation="vertical" isDecorative className="mx-0.5 h-3.5" />
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                title={t('删除 {0}', squad.name)}
                aria-label={t('删除 {0}', squad.name)}
                disabled={removing}
                className="size-7 text-foreground/70 hover:bg-danger/10 hover:text-danger"
                onClick={event => onRemove(event.currentTarget, squad)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>

        <div className={cn(styles.rosterSurface, 'space-y-2.5')}>
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <Users aria-hidden="true" className="size-3.5" />
              {t('成员')} <span className="tabular-nums">({squadHumans.length})</span>
            </span>
            {squadHumans.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {squadHumans.map(member => {
                  const isSelf = myActorId === member.id && !member.displayName.startsWith(t('我'))
                  const displayName = isSelf ? t('{0}（我）', member.displayName) : member.displayName
                  return (
                    <Chip key={member.id} size="sm" variant="secondary" className="max-w-full gap-1.5 ps-1">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold leading-none',
                          member.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
                        )}
                      >
                        {actorInitials(member.displayName)}
                      </span>
                      <Chip.Label className="truncate">{displayName}</Chip.Label>
                    </Chip>
                  )
                })}
              </div>
            ) : (
              <p className="text-xs text-muted">{t('暂未编入成员')}</p>
            )}
          </div>

          <Separator />

          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <Bot aria-hidden="true" className="size-3.5" />
              Bot <span className="tabular-nums">({squadBots.length})</span>
            </span>
            {squadBots.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {squadBots.map(bot => {
                  const engineLabel = bot.botEngine ? BOT_ENGINE_LABELS[bot.botEngine] : undefined
                  const tooltip = [engineLabel, !bot.enabled ? t('已停用') : undefined].filter(Boolean).join(' · ')
                  return (
                    <Chip
                      key={bot.id}
                      size="sm"
                      variant="secondary"
                      title={tooltip || undefined}
                      className={cn(!bot.enabled && 'opacity-65')}
                    >
                      <BotEngineIcon engine={bot.botEngine} className="size-3.5 shrink-0" />
                      <Chip.Label>
                        {bot.displayName}
                        {!bot.enabled ? t(' · 已停用') : ''}
                      </Chip.Label>
                    </Chip>
                  )
                })}
              </div>
            ) : (
              <p className="text-xs text-muted">{t('暂未编入 Bot')}</p>
            )}
          </div>
        </div>
      </div>

      <div className="min-w-0 space-y-2.5">
        <Separator />
        <div className="flex flex-col items-start gap-1.5 @min-[26rem]:flex-row @min-[26rem]:items-center @min-[26rem]:justify-between">
          {workflow ? (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className={cn(styles.workflowTrigger, '-ms-1 min-w-0 max-w-full justify-start overflow-hidden ps-2 pe-2.5 text-foreground/80 hover:text-foreground @min-[26rem]:flex-1')}
              onClick={onOpenWorkflow}
            >
              <GitFork aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{workflow.name}</span>
              <ArrowRight aria-hidden="true" className={cn(styles.workflowArrow, 'size-3 shrink-0 opacity-75')} />
            </Button>
          ) : (
            <span className="min-w-0 flex-1 truncate text-xs text-muted">{t('未绑定默认编排流')}</span>
          )}
          {isAdmin && (
            <div className="shrink-0 @min-[26rem]:ms-auto">
              <SquadActorPopover squad={squad} />
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}
