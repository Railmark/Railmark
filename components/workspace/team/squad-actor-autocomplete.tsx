'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Autocomplete } from '@heroui/react/autocomplete'
import { Chip } from '@heroui/react/chip'
import { ListBox } from '@heroui/react/list-box'
import { useFilter } from '@heroui/react/rac'
import { X } from 'lucide-react'
import type { TeamActor } from '@/lib/cloud/types'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PickerSearchField } from '@/components/ui/picker-search-field'
import { Separator } from '@/components/ui/separator'
import { BotEngineIcon } from './bot-engine-avatar'
import { actorInitials, renderSquadActorItem } from './squad-actor-picker'
import styles from './team-squads.module.scss'

const FIELD_COPY = {
  human: {
    get placeholder() { return t('选择或搜索成员…') },
    get searchLabel() { return t('搜索可编入的成员') },
    get searchPlaceholder() { return t('搜索成员姓名或邮箱…') },
    get emptyText() { return t('没有匹配的成员') },
    get noActorsText() { return t('当前空间还没有可编入的成员') },
    get selectAllText() { return t('全选成员') },
    get clearLabel() { return t('清空已选成员') },
  },
  bot: {
    get placeholder() { return t('选择或搜索 Bot 机器…') },
    get searchLabel() { return t('搜索可编入的 Bot 机器') },
    get searchPlaceholder() { return t('搜索 Bot 名称或引擎…') },
    get emptyText() { return t('没有匹配的 Bot 机器') },
    get noActorsText() { return t('当前空间还没有可编入的 Bot') },
    get selectAllText() { return t('全选 Bot') },
    get clearLabel() { return t('清空已选 Bot') },
  },
} as const

export function SquadActorField({
  id,
  labelId,
  kind,
  actors,
  selectedIds,
  onChange,
}: {
  id: string
  labelId: string
  kind: 'human' | 'bot'
  actors: TeamActor[]
  selectedIds: number[]
  onChange: (nextIds: number[]) => void
}) {
  const { contains } = useFilter({ sensitivity: 'base' })
  const copy = FIELD_COPY[kind]
  const selectedSet = new Set(selectedIds)
  const selectedActors = actors.filter(a => selectedSet.has(a.id))

  return (
    <Autocomplete
      selectionMode="multiple"
      variant="secondary"
      fullWidth
      aria-labelledby={labelId}
      value={selectedIds.map(String)}
      onChange={keys => {
        const list = Array.isArray(keys) ? keys : keys !== null ? [keys] : []
        onChange(list.map(k => Number(k)).filter(n => !Number.isNaN(n)))
      }}
      onClear={selectedActors.length > 1 ? () => onChange([]) : undefined}
    >
      <Autocomplete.Trigger id={id} className={styles.compositeTrigger}>
        <Autocomplete.Value className="min-w-0 flex-1">
          {selectedActors.length > 0 ? (
            <div className={styles.triggerChips}>
              {selectedActors.map(actor => (
                <Chip key={actor.id} size="sm" variant="secondary" className="max-w-full gap-1.5 border border-border bg-surface ps-1 pe-1">
                  {actor.kind === 'bot' ? (
                    <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-default/80 text-foreground">
                      <BotEngineIcon engine={actor.botEngine} className="size-3" />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold leading-none',
                        actor.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
                      )}
                    >
                      {actorInitials(actor.displayName)}
                    </span>
                  )}
                  <Chip.Label className="max-w-36 truncate">{actor.displayName}</Chip.Label>
                  <button
                    type="button"
                    aria-label={t('移除 {0}', actor.displayName)}
                    className={styles.chipRemove}
                    onPointerDown={e => e.stopPropagation()}
                    onMouseDown={e => e.stopPropagation()}
                    onClick={e => {
                      e.stopPropagation()
                      onChange(selectedIds.filter(item => item !== actor.id))
                    }}
                  >
                    <X aria-hidden="true" className="size-3" />
                  </button>
                </Chip>
              ))}
            </div>
          ) : (
            <span className="text-field-placeholder">{copy.placeholder}</span>
          )}
        </Autocomplete.Value>
        {selectedActors.length > 1 && <Autocomplete.ClearButton aria-label={copy.clearLabel} />}
        <Autocomplete.Indicator />
      </Autocomplete.Trigger>

      <Autocomplete.Popover placement={kind === 'bot' ? 'top' : 'bottom'} className={cn(styles.actorDropdownPopover, 'p-0')}>
        <Autocomplete.Filter filter={contains}>
          <div className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-2">
            <div className="min-w-0 flex-1">
              <PickerSearchField label={copy.searchLabel} placeholder={copy.searchPlaceholder} autoFocus />
            </div>
            {actors.length > 0 && selectedIds.length < actors.length && (
              <Button type="button" size="xs" variant="ghost" className="shrink-0" onClick={() => onChange(actors.map(a => a.id))}>
                {copy.selectAllText}
              </Button>
            )}
          </div>
          <Separator />
          <ListBox render={renderScrollViewport}
            aria-label={copy.searchLabel}
            escapeKeyBehavior="none"
            className="max-h-44 p-1.5 outline-none"
            renderEmptyState={() => (
              <p className="py-4 text-center text-xs text-muted">
                {actors.length ? copy.emptyText : copy.noActorsText}
              </p>
            )}
          >
            {actors.map(actor => renderSquadActorItem(actor))}
          </ListBox>
        </Autocomplete.Filter>
      </Autocomplete.Popover>
    </Autocomplete>
  )
}
