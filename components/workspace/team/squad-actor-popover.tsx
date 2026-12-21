'use client'

import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor, TeamSquad } from '@/lib/cloud/types'
import { cn, readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SquadActorFilterList } from './squad-actor-picker'
import styles from './team-squads.module.scss'

type ActorTab = 'human' | 'bot'

export function SquadActorPopover({ squad, disabled = false }: {
  squad: TeamSquad
  disabled?: boolean
}) {
  const { actors, toggleSquadActor } = useTeamStore()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<ActorTab>('human')
  const [busyId, setBusyId] = useState<number>()
  const [error, setError] = useState('')

  const humans = actors.filter(a => a.kind === 'human' && a.enabled)
  const bots = actors.filter(a => a.kind === 'bot')
  const assignedSet = new Set(squad.actorIds)
  const assignedHumans = humans.filter(a => assignedSet.has(a.id)).length
  const assignedBots = bots.filter(a => assignedSet.has(a.id)).length

  async function toggleActor(actor: TeamActor): Promise<void> {
    if (busyId !== undefined) return
    setBusyId(actor.id)
    setError('')
    try {
      await toggleSquadActor(squad.id, actor.id)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusyId(undefined)
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) setError('') }}>
      <PopoverTrigger>
        <Button type="button" size="xs" variant="secondary" disabled={disabled}>
          <Plus aria-hidden="true" className="size-3" />{t('编入人 / Bot')}
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" sideOffset={6} collisionPadding={8} className={cn(styles.popoverMotion, 'w-80 overflow-hidden p-0')}>
        <div className="space-y-2 px-3 pt-2.5 pb-2">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle className="min-w-0 truncate text-xs font-semibold">{t('编入 ·')} {squad.name}</PopoverTitle>
            <Chip size="sm" variant="secondary" className="shrink-0">
              <Chip.Label className="font-mono text-[11px] tabular-nums">
                {assignedHumans} {t('人 ·')} {assignedBots} Bot
              </Chip.Label>
            </Chip>
          </div>
          <Tabs value={tab} onValueChange={v => setTab(v as ActorTab)}>
            <TabsList aria-label={t('切换成员或 Bot 机器')} className="w-full">
              <TabsTrigger value="human" className="flex-1">{t('成员 (')}{humans.length})</TabsTrigger>
              <TabsTrigger value="bot" className="flex-1">{t('Bot 机器 (')}{bots.length})</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <p className="px-3.5 pb-2 text-[11px] text-muted">{t('点选后立即更新编组。')}</p>
        <Separator />
        <SquadActorFilterList
          key={`${open ? `open-${squad.id}` : 'closed'}-${tab}`}
          actors={tab === 'human' ? humans : bots}
          selectedIds={squad.actorIds}
          onToggle={actor => void toggleActor(actor)}
          busyActorId={busyId}
          searchLabel={tab === 'human' ? t('搜索可编入 {0} 的成员', squad.name) : t('搜索可编入 {0} 的 Bot 机器', squad.name)}
          searchPlaceholder={tab === 'human' ? t('搜索成员姓名或邮箱…') : t('搜索 Bot 名称或引擎…')}
          emptyText={tab === 'human' ? t('没有匹配的成员') : t('没有匹配的 Bot 机器')}
          maxHeightClass="max-h-56"
        />
        {error && (
          <div className="px-2.5 pb-2.5">
            <ErrorLine message={error} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
