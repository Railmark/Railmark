'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Header } from '@heroui/react/header'
import { User, UserMinus } from 'lucide-react'
import type { TeamActor } from '@/lib/cloud/types'
import { useTeamStore } from '@/lib/cloud/team-store'
import { BOT_ENGINE_LABELS } from '@/lib/cloud/workflow-templates'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { actorInitials } from '../team/squad-actor-picker'

function ActorItem({ actor }: { actor: TeamActor }) {
  const isBot = actor.kind === 'bot'
  return (
    <Dropdown.Item key={`actor:${actor.id}`} id={`actor:${actor.id}`} textValue={actor.displayName}>
      {isBot ? (
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2">
            <BotCharacterAvatar
              size={18}
              avatar={actor.botConfig?.avatar}
              seed={{ id: actor.id, name: actor.displayName, role: actor.botRole }}
            />
            <span className="truncate text-xs">{actor.displayName}</span>
          </span>
          {actor.botEngine && (
            <span className="shrink-0 font-mono text-[10px] text-muted">
              {BOT_ENGINE_LABELS[actor.botEngine]}
            </span>
          )}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-4.5 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold leading-none',
              actor.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
            )}
          >
            {actorInitials(actor.displayName)}
          </span>
          <span className="truncate text-xs">{actor.displayName}</span>
          <span className="text-[11px] text-muted">#{actor.id}{actor.jobs?.length ? ` · ${actor.jobs.join(' · ')}` : ''}</span>
          {!actor.userId && <span className="shrink-0 text-[10px] text-muted">{t('占位')}</span>}
        </span>
      )}
      <Dropdown.ItemIndicator />
    </Dropdown.Item>
  )
}

export function ActorPicker({
  value,
  actorId, humansOnly,
  squadId = 0,
  disabled = false,
  compact = false,
  className,
  onChange,
}: {
  actorId?: number
  humansOnly?: boolean
  value: string
  squadId?: number
  disabled?: boolean
  compact?: boolean
  className?: string
  onChange: (name: string, id: number) => void
}) {
  const all = useTeamStore(state => state.actors)
  const actors = all.filter(a => a.enabled && (!humansOnly || a.kind === 'human'))
  const squads = useTeamStore(state => state.squads)
  const activeSquad = squadId > 0 ? squads.find(s => s.id === squadId) : undefined
  const squadActorSet = new Set(activeSquad?.actorIds ?? [])
  const squadActors = activeSquad
    ? actors.filter(a => squadActorSet.has(a.id) && (a.kind === 'human' || a.enabled))
    : []
  const squadVisibleSet = new Set(squadActors.map(a => a.id))
  const humans = actors.filter(a => a.kind === 'human' && !squadVisibleSet.has(a.id))
  const bots = actors.filter(a => a.kind === 'bot' && a.enabled && !squadVisibleSet.has(a.id))
  const same = all.filter(a => a.displayName === value)
  const matched = actorId ? all.find(a => a.id === actorId) : same.length === 1 ? same[0] : undefined
  const isBot = matched?.kind === 'bot'

  return (
    <Dropdown>
      <Button
        type="button"
        variant="ghost"
        size={compact ? 'xs' : 'sm'}
        disabled={disabled}
        aria-label={t('负责人：{0}', value || t('未指定'))}
        tooltip={value ? t('负责人：{0}', value) : t('指派负责人或 Bot')}
        className={cn(
          compact ? 'h-6 max-w-full justify-start rounded-full px-1.5 text-xs font-normal' : '-ms-1.5 h-7 max-w-full justify-start px-1.5 text-xs',
          !value && 'text-muted',
          className,
        )}>
        {isBot && matched ? (
          <BotCharacterAvatar
            size={18}
            avatar={matched.botConfig?.avatar}
            seed={{ id: matched.id, name: matched.displayName, role: matched.botRole }}
          />
        ) : matched ? (
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold leading-none',
              matched.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
            )}
          >
            {actorInitials(matched.displayName)}
          </span>
        ) : (
          <User aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        )}
        <span className="truncate">{matched?.displayName || value || t('未指定')}{matched && same.length > 1 ? ' #' + matched.id : ''}</span>
      </Button>
      <Dropdown.Popover placement={compact ? 'bottom end' : 'bottom start'}>
        <Dropdown.Menu render={renderScrollViewport}
          aria-label={t('选择负责人或 Bot')}
          selectionMode="single"
          selectedKeys={matched ? [`actor:${matched.id}`] : []}
          onAction={key => {
            const next = String(key)
            if (next === '__clear__') {
              onChange('', 0)
              return
            }
            if (next.startsWith('actor:')) {
              const targetId = Number(next.slice(6))
              const chosen = actors.find(a => a.id === targetId)
              if (chosen) onChange(chosen.displayName, chosen.id)
            }
          }}>
          {squadActors.length > 0 && activeSquad && (
            <Dropdown.Section>
              <Header>{activeSquad.name} {t('· 小队成员')}</Header>
              {squadActors.map(actor => <ActorItem key={actor.id} actor={actor} />)}
            </Dropdown.Section>
          )}
          {humans.length > 0 && (
            <Dropdown.Section>
              <Header>{squadActors.length > 0 ? t('其他团队成员') : t('团队成员')}</Header>
              {humans.map(actor => <ActorItem key={actor.id} actor={actor} />)}
            </Dropdown.Section>
          )}
          {bots.length > 0 && (
            <Dropdown.Section>
              <Header>{squadActors.length > 0 ? t('其他 Bot 机器') : t('Bot 机器')}</Header>
              {bots.map(bot => <ActorItem key={bot.id} actor={bot} />)}
            </Dropdown.Section>
          )}
          {value && (
            <Dropdown.Item key="__clear__" id="__clear__" textValue={t('取消指派')}>
              <span className="inline-flex items-center gap-2 text-xs text-muted">
                <span className="inline-flex size-4.5 shrink-0 items-center justify-center">
                  <UserMinus aria-hidden="true" className="size-3.5" />
                </span>
                <span>{t('取消指派')}</span>
              </span>
            </Dropdown.Item>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
