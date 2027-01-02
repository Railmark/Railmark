'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Dropdown } from '@heroui/react/dropdown'
import { Check, Eraser, Users } from 'lucide-react'
import { useTeamStore } from '@/lib/cloud/team-store'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export function SquadPicker({
  value = 0,
  disabled = false,
  compact = false,
  onChange,
}: {
  value?: number
  disabled?: boolean
  compact?: boolean
  onChange: (squadId: number, defaultWorkflowId?: number) => void
}) {
  const squads = useTeamStore(state => state.squads)
  const selected = squads.find(s => s.id === value)

  if (squads.length === 0) return null

  return (
    <Dropdown>
      <Button
        type="button"
        variant="ghost"
        size={compact ? 'xs' : 'sm'}
        disabled={disabled}
        aria-label={t('归属小队：{0}', selected ? selected.name : t('未分配'))}
        tooltip={selected ? `${selected.name}（${selected.issuePrefix}）` : t('分配交付小队')}
        className={cn(
          compact ? 'h-6 max-w-36 px-1.5 text-xs' : '-ms-1.5 h-7 max-w-full justify-start px-1.5 text-xs',
          !selected && 'text-muted',
        )}>
        <Users aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        {selected ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <Chip size="sm" variant="secondary" className="h-4 px-1">
              <Chip.Label className="font-mono text-[11px]">{selected.issuePrefix}</Chip.Label>
            </Chip>
            <span className="truncate font-medium">{selected.name}</span>
          </span>
        ) : (
          <span className="truncate">{t('未分配小队')}</span>
        )}
      </Button>
      <Dropdown.Popover placement={compact ? 'bottom end' : 'bottom start'}>
        <Dropdown.Menu render={renderScrollViewport}
          aria-label={t('选择归属小队')}
          selectionMode="single"
          selectedKeys={selected ? [`squad:${selected.id}`] : []}
          onAction={key => {
            const next = String(key)
            if (next === '__clear__') {
              onChange(0, undefined)
              return
            }
            if (next.startsWith('squad:')) {
              const targetId = Number(next.slice(6))
              const chosen = squads.find(s => s.id === targetId)
              if (chosen) onChange(chosen.id, chosen.defaultWorkflowId)
            }
          }}>
          {squads.map(squad => (
            <Dropdown.Item key={`squad:${squad.id}`} id={`squad:${squad.id}`} textValue={squad.name}>
              <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Chip size="sm" variant="secondary" className="h-4 shrink-0 px-1">
                    <Chip.Label className="font-mono text-[11px]">{squad.issuePrefix}</Chip.Label>
                  </Chip>
                  <span className="truncate">{squad.name}</span>
                </span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                  {squad.actorIds.length} {t('成员')}
                </span>
              </span>
              <Dropdown.ItemIndicator>
                {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
              </Dropdown.ItemIndicator>
            </Dropdown.Item>
          ))}
          {selected && (
            <Dropdown.Item key="__clear__" id="__clear__" textValue={t('取消小队归属')}>
              <span className="inline-flex items-center gap-1.5 text-muted">
                <Eraser aria-hidden="true" className="size-3.5" />{t('取消小队归属')}
              </span>
            </Dropdown.Item>
          )}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
