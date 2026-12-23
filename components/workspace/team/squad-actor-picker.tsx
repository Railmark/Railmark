'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Avatar } from '@heroui/react/avatar'
import { ListBox } from '@heroui/react/list-box'
import type { Key } from '@heroui/react/rac'
import { Check, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { BotRole, TeamActor } from '@/lib/cloud/types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { cn } from '@/lib/utils'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { BotCharacterAvatar } from './bot-character-avatar'
import styles from './team-squads.module.scss'

export function actorInitials(name: string): string {
  const clean = name.trim()
  if (!clean) return 'RM'
  return clean.slice(0, /^[\u4e00-\u9fa5]/.test(clean) ? 1 : 2).toUpperCase()
}

export function botRoleIconColor(role?: BotRole): string {
  if (role === 'verifier') return 'text-success'
  if (role === 'planner') return 'text-warning'
  if (role === 'coder') return 'text-accent'
  return 'text-muted'
}

export function findCurrentUserActor(actors: TeamActor[], userId?: string): TeamActor | undefined {
  if (!userId) return undefined
  return actors.find(a => a.kind === 'human' && a.userId === userId)
}

export function actorSearchText(actor: TeamActor): string {
  const engineLabel = actor.botEngine ? BOT_ENGINE_LABELS[actor.botEngine] : ''
  const roleLabel = actor.botRole ? BOT_ROLE_PRESETS[actor.botRole]?.label : ''
  return [actor.displayName, actor.id, ...actor.jobs ?? [], actor.email ?? '', actor.botEngine ?? '', engineLabel, roleLabel]
    .filter(Boolean)
    .join(' ')
}

export function renderSquadActorItem(actor: TeamActor, busyActorId?: number) {
  const busy = busyActorId === actor.id
  const engineLabel = actor.botEngine ? BOT_ENGINE_LABELS[actor.botEngine] : ''
  const botMeta = [engineLabel, !actor.enabled ? t('已停用') : ''].filter(Boolean).join(' · ')

  return (
    <ListBox.Item
      key={actor.id}
      id={String(actor.id)}
      textValue={actorSearchText(actor)}
      aria-busy={busy || undefined}
      className={styles.actorListItem}
    >
      {actor.kind === 'human' ? (
        <>
          <Avatar size="sm" variant="soft" color={actor.userId ? 'accent' : 'default'}>
            <Avatar.Fallback>{actorInitials(actor.displayName)}</Avatar.Fallback>
          </Avatar>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-xs font-medium text-foreground">{actor.displayName}</span>
            <span className="truncate text-[11px] text-muted">
              #{actor.id}{!actor.userId && t(' · 占位')}{actor.email && ` · ${actor.email}`}
            </span>
          </div>
        </>
      ) : (
        <>
          <BotCharacterAvatar
            avatar={actor.botConfig?.avatar}
            seed={{ id: actor.id, name: actor.displayName, role: actor.botRole, slotKey: actor.botConfig?.slotKey }}
            size={22}
            disabled={!actor.enabled}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className={cn('truncate text-xs font-medium', actor.enabled ? 'text-foreground' : 'text-muted')}>
              {actor.displayName}
            </span>
            {botMeta && (
              <span className="truncate font-mono text-[11px] text-muted">{botMeta}</span>
            )}
          </div>
        </>
      )}
      <ListBox.ItemIndicator>
        {({ isSelected }) => busy
          ? <Spinner aria-hidden="true" className="size-3.5" />
          : isSelected
            ? <Check aria-hidden="true" className="size-3.5 text-accent" />
            : null}
      </ListBox.ItemIndicator>
    </ListBox.Item>
  )
}

export function SquadActorFilterList({
  actors,
  selectedIds,
  onToggle,
  busyActorId,
  searchLabel,
  searchPlaceholder,
  emptyText,
  maxHeightClass = 'max-h-56',
}: {
  actors: TeamActor[]
  selectedIds: number[]
  onToggle: (actor: TeamActor) => void
  busyActorId?: number
  searchLabel: string
  searchPlaceholder: string
  emptyText: string
  maxHeightClass?: string
}) {
  const [query, setQuery] = useState('')
  const keyword = query.trim().toLowerCase()
  const visible = useMemo(
    () => keyword ? actors.filter(a => actorSearchText(a).toLowerCase().includes(keyword)) : actors,
    [actors, keyword],
  )
  const visibleIdSet = useMemo(() => new Set(visible.map(a => a.id)), [visible])
  const selectedKeys = useMemo(
    () => new Set(selectedIds.filter(id => visibleIdSet.has(id)).map(String)),
    [selectedIds, visibleIdSet],
  )

  function handleSelection(keys: 'all' | Set<Key>): void {
    if (keys === 'all') return
    const nextKeys = new Set([...keys].map(String))
    const changed = visible.find(a => selectedKeys.has(String(a.id)) !== nextKeys.has(String(a.id)))
    if (changed) onToggle(changed)
  }

  return (
    <div className="flex min-h-0 flex-col">
      <div className="px-2.5 pt-2 pb-2">
        <InputGroup variant="secondary" className="w-full">
          <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
          <InputGroupInput
            aria-label={searchLabel}
            placeholder={searchPlaceholder}
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query.trim().length > 0 && (
            <InputGroupAddon align="inline-end">
              <button
                type="button"
                aria-label={t('清空搜索')}
                className="inline-flex size-5 items-center justify-center rounded-full text-muted hover:text-foreground"
                onClick={() => setQuery('')}
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </InputGroupAddon>
          )}
        </InputGroup>
      </div>
      <Separator />
      <ListBox render={renderScrollViewport}
        aria-label={searchLabel}
        selectionMode="multiple"
        escapeKeyBehavior="none"
        selectedKeys={selectedKeys}
        onSelectionChange={handleSelection}
        className={cn(maxHeightClass, 'overflow-y-auto p-1.5 outline-none')}
        renderEmptyState={() => (
          <p className="py-4 text-center text-xs text-muted">{emptyText}</p>
        )}
      >
        {visible.map(actor => renderSquadActorItem(actor, busyActorId))}
      </ListBox>
    </div>
  )
}
