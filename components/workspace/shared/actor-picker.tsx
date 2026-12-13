'use client'

import { Dropdown } from '@heroui/react/dropdown'
import { Header } from '@heroui/react/header'
import { Check, User, UserMinus } from 'lucide-react'
import { BOT_ENGINE_LABELS } from '../../../lib/cloud/workflow-templates'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { BotEngineIcon } from '../team/bot-engine-avatar'

export function ActorPicker({
  value,
  disabled = false,
  compact = false,
  onChange,
}: {
  value: string
  disabled?: boolean
  compact?: boolean
  onChange: (name: string) => void
}) {
  const actors = useTeamStore(state => state.actors)
  const humans = actors.filter(a => a.kind === 'human')
  const bots = actors.filter(a => a.kind === 'bot' && a.enabled)
  const matched = actors.find(a => a.displayName === value)
  const isBot = matched?.kind === 'bot'

  return (
    <Dropdown>
      <Button
        type="button"
        variant="ghost"
        size={compact ? 'xs' : 'sm'}
        disabled={disabled}
        aria-label={`负责人：${value || '未指定'}`}
        title={value ? `指派给：${value}` : '指派负责人或 Bot'}
        className={cn(
          compact ? 'h-6 max-w-28 px-1.5 text-xs' : '-ms-1.5 h-7 max-w-full justify-start px-1.5 text-xs',
          !value && 'text-muted',
        )}>
        {isBot ? (
          <BotEngineIcon engine={matched?.botEngine} className="size-3.5 shrink-0" />
        ) : (
          <User aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        )}
        <span className="truncate">{value || '未指定'}</span>
      </Button>
      <Dropdown.Popover placement={compact ? 'bottom end' : 'bottom start'}>
        <Dropdown.Menu
          aria-label="选择负责人或 Bot"
          selectionMode="single"
          selectedKeys={matched ? [`actor:${matched.id}`] : []}
          onAction={key => {
            const next = String(key)
            if (next === '__clear__') {
              onChange('')
              return
            }
            if (next.startsWith('actor:')) {
              const targetId = Number(next.slice(6))
              const chosen = actors.find(a => a.id === targetId)
              if (chosen) onChange(chosen.displayName)
            }
          }}>
          {humans.length > 0 && (
            <Dropdown.Section>
              <Header>团队成员</Header>
              {humans.map(actor => (
                <Dropdown.Item key={`actor:${actor.id}`} id={`actor:${actor.id}`} textValue={actor.displayName}>
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <User aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                    <span className="truncate">{actor.displayName}</span>
                    {!actor.userId && <span className="shrink-0 text-[10px] text-muted">占位</span>}
                  </span>
                  <Dropdown.ItemIndicator>
                    {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
                  </Dropdown.ItemIndicator>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          )}
          {bots.length > 0 && (
            <Dropdown.Section>
              <Header>Bot 机器</Header>
              {bots.map(bot => (
                <Dropdown.Item key={`actor:${bot.id}`} id={`actor:${bot.id}`} textValue={bot.displayName}>
                  <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <BotEngineIcon engine={bot.botEngine} className="size-3.5 shrink-0" />
                      <span className="truncate">{bot.displayName}</span>
                    </span>
                    {bot.botEngine && (
                      <span className="shrink-0 font-mono text-[10px] text-muted">
                        {BOT_ENGINE_LABELS[bot.botEngine]}
                      </span>
                    )}
                  </span>
                  <Dropdown.ItemIndicator>
                    {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
                  </Dropdown.ItemIndicator>
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          )}
          {value && (
            <Dropdown.Item key="__clear__" id="__clear__" textValue="取消指派">
              <span className="inline-flex items-center gap-1.5 text-muted">
                <UserMinus aria-hidden="true" className="size-3.5" />取消指派
              </span>
            </Dropdown.Item>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
