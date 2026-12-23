'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { ListBox } from '@heroui/react/list-box'
import type { Key } from '@heroui/react/rac'
import { Check, Plus, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { cn, readableError } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import styles from './team-members.module.scss'

export function MemberSquadsPopover({
  member,
  hasSquads = false,
  disabled = false,
}: {
  member: TeamActor
  hasSquads?: boolean
  disabled?: boolean
}) {
  const { squads, toggleSquadActor } = useTeamStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<number>()
  const [error, setError] = useState('')

  const keyword = query.trim().toLowerCase()
  const visible = useMemo(
    () => keyword
      ? squads.filter(sq => `${sq.name} ${sq.issuePrefix}`.toLowerCase().includes(keyword))
      : squads,
    [squads, keyword],
  )
  const visibleIdSet = useMemo(() => new Set(visible.map(sq => sq.id)), [visible])
  const joinedCount = squads.filter(sq => sq.actorIds.includes(member.id)).length
  const selectedKeys = useMemo(
    () => new Set(
      squads
        .filter(sq => visibleIdSet.has(sq.id) && sq.actorIds.includes(member.id))
        .map(sq => String(sq.id)),
    ),
    [squads, visibleIdSet, member.id],
  )

  if (!squads.length) return null

  async function toggle(squadId: number): Promise<void> {
    if (busyId !== undefined) return
    setBusyId(squadId)
    setError('')
    try {
      await toggleSquadActor(squadId, member.id)
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusyId(undefined)
    }
  }

  function handleSelection(keys: 'all' | Set<Key>): void {
    if (keys === 'all') return
    const nextKeys = new Set([...keys].map(String))
    const changed = visible.find(sq => selectedKeys.has(String(sq.id)) !== nextKeys.has(String(sq.id)))
    if (changed) void toggle(changed.id)
  }

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (!next) {
          setQuery('')
          setError('')
        }
      }}
    >
      <PopoverTrigger>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={disabled}
          aria-label={t('调整 {0} 所属小团队', member.displayName)}
          className="h-7 shrink-0 whitespace-nowrap rounded-full border border-dashed border-[var(--border)] px-2.5 text-xs text-muted hover:border-[var(--border-hover)] hover:bg-[var(--surface-row-hover)] hover:text-foreground @min-[48rem]:h-6.5"
        >
          <Plus aria-hidden="true" className="size-3" />
          {hasSquads ? t('编入') : t('编入小团队')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={8}
        className={cn(styles.popoverMotion, 'w-72 overflow-hidden rounded-[var(--rm-radius-xl)] p-0')}
      >
        <div className="space-y-2 px-3 pt-2.5 pb-2">
          <div className="flex items-center justify-between gap-2">
            <PopoverTitle className="min-w-0 truncate text-xs font-semibold">
              {member.displayName} {t('的小团队')}
            </PopoverTitle>
            <Chip size="sm" variant="secondary" className="shrink-0">
              <Chip.Label className="font-mono text-[11px] tabular-nums">
                {joinedCount} / {squads.length}
              </Chip.Label>
            </Chip>
          </div>
          {squads.length > 3 && (
            <InputGroup variant="secondary" className="w-full">
              <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
              <InputGroupInput
                aria-label={t('搜索 {0} 可编入的小团队', member.displayName)}
                placeholder={t('按名称或前缀筛选…')}
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              {query.trim().length > 0 && (
                <InputGroupAddon align="inline-end">
                  <button
                    type="button"
                    aria-label={t('清空小团队搜索')}
                    className="inline-flex size-5 items-center justify-center rounded-full text-muted hover:text-foreground"
                    onClick={() => setQuery('')}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </InputGroupAddon>
              )}
            </InputGroup>
          )}
        </div>
        <Separator />
        <ListBox render={renderScrollViewport}
          aria-label={t('{0} 所属小团队', member.displayName)}
          selectionMode="multiple"
          escapeKeyBehavior="none"
          selectedKeys={selectedKeys}
          onSelectionChange={handleSelection}
          className="max-h-56 p-1.5 outline-none"
          renderEmptyState={() => (
            <p className="py-4 text-center text-xs text-muted">{t('没有匹配的小团队')}</p>
          )}
        >
          {visible.map(sq => {
            const busy = busyId === sq.id
            return (
              <ListBox.Item
                key={sq.id}
                id={String(sq.id)}
                textValue={`${sq.issuePrefix} ${sq.name}`}
                aria-busy={busy || undefined}
                className={styles.squadListItem}
              >
                <Chip size="sm" variant="secondary" className="shrink-0">
                  <Chip.Label className="font-mono text-[11px] font-medium">{sq.issuePrefix}</Chip.Label>
                </Chip>
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{sq.name}</span>
                <ListBox.ItemIndicator>
                  {({ isSelected }) => busy
                    ? <Spinner aria-hidden="true" className="size-3.5" />
                    : isSelected
                      ? <Check aria-hidden="true" className="size-3.5 text-accent" />
                      : null}
                </ListBox.ItemIndicator>
              </ListBox.Item>
            )
          })}
        </ListBox>
        {error && (
          <div className="px-2.5 pb-2.5">
            <ErrorLine message={error} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
