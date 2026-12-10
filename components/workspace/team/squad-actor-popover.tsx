'use client'

import { Avatar } from '@heroui/react/avatar'
import { Checkbox } from '@heroui/react/checkbox'
import { Chip } from '@heroui/react/chip'
import { Bot, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { TeamActor, TeamSquad } from '../../../lib/cloud/types'
import { cn, readableError } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '../../ui/input-group'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'
import { ScrollArea } from '../../ui/scroll-area'
import { Separator } from '../../ui/separator'
import { Spinner } from '../../ui/spinner'
import styles from './team-squads.module.scss'

function initials(name: string): string {
  const clean = name.trim()
  if (!clean) return 'RM'
  return clean.slice(0, /^[\u4e00-\u9fa5]/.test(clean) ? 1 : 2).toUpperCase()
}

export function SquadActorPopover({ squad, disabled = false }: {
  squad: TeamSquad
  disabled?: boolean
}) {
  const { actors, toggleSquadActor } = useTeamStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number>()
  const [error, setError] = useState('')

  const keyword = query.trim().toLowerCase()
  const visible = keyword
    ? actors.filter(a => a.displayName.toLowerCase().includes(keyword) || (a.email ?? '').toLowerCase().includes(keyword))
    : actors
  const humans = visible.filter(a => a.kind === 'human')
  const bots = visible.filter(a => a.kind === 'bot')
  const assigned = new Set(squad.actorIds)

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
    <Popover open={open} onOpenChange={next => { setOpen(next); if (!next) { setQuery(''); setError('') } }}>
      <PopoverTrigger>
        <Button type="button" size="xs" variant="secondary" disabled={disabled}>
          <Plus aria-hidden="true" className="size-3" />编入人 / Bot
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" sideOffset={6} collisionPadding={8} className={cn(styles.popoverMotion, 'w-76 p-3')}>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle className="text-xs font-semibold">组合「{squad.name}」成员与 Bot</PopoverTitle>
            <Chip size="sm" variant="secondary">
              <Chip.Label className="font-mono text-[11px] tabular-nums">{squad.actorIds.length}</Chip.Label>
            </Chip>
          </div>
          <InputGroup variant="secondary">
            <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
            <InputGroupInput
              aria-label={`搜索可编入 ${squad.name} 的成员或 Bot`}
              placeholder="搜索成员或 Bot…"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </InputGroup>
          <ScrollArea className="max-h-60">
            <div className="space-y-2.5 pe-1">
              {humans.length > 0 && (
                <div className="space-y-1">
                  <p className="px-1 text-[11px] font-medium text-muted">成员 ({humans.length})</p>
                  {humans.map(actor => {
                    const selected = assigned.has(actor.id)
                    const busy = busyId === actor.id
                    return (
                      <Checkbox
                        key={actor.id}
                        isSelected={selected}
                        isDisabled={busy}
                        onChange={() => void toggleActor(actor)}
                        className={cn(styles.actorOption, selected && styles.actorOptionSelected)}
                      >
                        <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                        <Checkbox.Content className="min-w-0 flex-1 flex-row items-center gap-2">
                          <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'}>
                            <Avatar.Fallback>{initials(actor.displayName)}</Avatar.Fallback>
                          </Avatar>
                          <span className="min-w-0 flex-1 truncate text-xs">{actor.displayName}</span>
                          {!actor.userId && (
                            <Chip size="sm" variant="secondary"><Chip.Label className="text-[11px]">占位</Chip.Label></Chip>
                          )}
                          {busy && <Spinner aria-hidden="true" className="size-3 shrink-0" />}
                        </Checkbox.Content>
                      </Checkbox>
                    )
                  })}
                </div>
              )}

              {humans.length > 0 && bots.length > 0 && <Separator />}

              {bots.length > 0 && (
                <div className="space-y-1">
                  <p className="px-1 text-[11px] font-medium text-muted">Bot 机器 ({bots.length})</p>
                  {bots.map(bot => {
                    const selected = assigned.has(bot.id)
                    const busy = busyId === bot.id
                    return (
                      <Checkbox
                        key={bot.id}
                        isSelected={selected}
                        isDisabled={busy}
                        onChange={() => void toggleActor(bot)}
                        className={cn(styles.actorOption, selected && styles.actorOptionSelected)}
                      >
                        <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                        <Checkbox.Content className="min-w-0 flex-1 flex-row items-center gap-2">
                          <Avatar size="sm" variant="soft" color="accent">
                            <Avatar.Fallback><Bot aria-hidden="true" className="size-3.5" /></Avatar.Fallback>
                          </Avatar>
                          <span className="min-w-0 flex-1 truncate text-xs">{bot.displayName}</span>
                          {bot.botEngine && (
                            <span className="shrink-0 font-mono text-[11px] text-muted">
                              {BOT_ENGINE_LABELS[bot.botEngine]}
                            </span>
                          )}
                          {busy && <Spinner aria-hidden="true" className="size-3 shrink-0" />}
                        </Checkbox.Content>
                      </Checkbox>
                    )
                  })}
                </div>
              )}

              {!humans.length && !bots.length && (
                <p className="py-4 text-center text-xs text-muted">没有匹配的成员或 Bot</p>
              )}
            </div>
          </ScrollArea>
          <ErrorLine message={error} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
