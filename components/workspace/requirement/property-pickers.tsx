'use client'

import { Dropdown } from '@heroui/react/dropdown'
import { Header } from '@heroui/react/header'
import { Check, Eraser, Layers, Tag, User } from 'lucide-react'
import { REQUIREMENT_CATEGORIES, requirementCategoryLabel } from '@/lib/constants'
import { useTeamStore } from '@/lib/cloud/team-store'
import { t } from '@/lib/i18n'
import type { Version } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { renderScrollViewport } from '@/components/ui/scroll-area'
import { actorInitials } from '../team/squad-actor-picker'

const triggerClass = '-ms-1.5 h-7 max-w-full justify-start rounded-full px-1.5 text-xs font-normal'

export function VersionPicker({ value, versions, disabled, onChange }: {
  value: number
  versions: Version[]
  disabled?: boolean
  onChange: (versionId: number) => void
}) {
  const current = versions.find(v => v.id === value)
  const options = versions.filter(v => v.state === 'open' || v.id === value)
  const label = current?.name ?? (value ? t('待核对') : t('未入版'))

  return (
    <Dropdown>
      <Button type="button" variant="ghost" size="sm" disabled={disabled}
        aria-label={t('版本：{0}', label)}
        className={cn(triggerClass, !current && 'text-muted')}>
        <Layers aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        <span className="truncate">{label}</span>
      </Button>
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu render={renderScrollViewport} aria-label={t('选择版本')}
          selectionMode="single" selectedKeys={[String(value)]}
          onAction={key => {
            const next = Number(key)
            if (!Number.isNaN(next) && next !== value) onChange(next)
          }}>
          <Dropdown.Item id="0" key="0" textValue={t('未入版')}>
            <span className="text-xs text-muted">{t('未入版')}</span>
            <Dropdown.ItemIndicator>
              {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
            </Dropdown.ItemIndicator>
          </Dropdown.Item>
          {options.map(ver => (
            <Dropdown.Item id={String(ver.id)} key={String(ver.id)} textValue={ver.name}>
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <Layers aria-hidden="true" className="size-3 shrink-0 text-muted" />
                <span className="truncate text-xs">{ver.name}</span>
              </span>
              <Dropdown.ItemIndicator>
                {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
              </Dropdown.ItemIndicator>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

export function HumanRolePicker({ roleLabel, actorId, disabled, onChange }: {
  roleLabel: string
  actorId?: number
  disabled?: boolean
  onChange: (nextId: number) => void
}) {
  const all = useTeamStore(state => state.actors)
  const humans = all.filter(a => a.enabled && a.kind === 'human')
  const matched = actorId ? all.find(a => a.id === actorId) : undefined
  const label = matched?.displayName ?? (actorId ? t('待核对') : t('未指定'))

  return (
    <Dropdown>
      <Button type="button" variant="ghost" size="sm" disabled={disabled}
        aria-label={`${roleLabel}：${label}`}
        className={cn(triggerClass, !matched && 'text-muted')}>
        {matched ? (
          <span aria-hidden="true" className={cn(
            'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold leading-none',
            matched.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
          )}>
            {actorInitials(matched.displayName)}
          </span>
        ) : (
          <User aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        )}
        <span className="truncate">{label}</span>
      </Button>
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu render={renderScrollViewport} aria-label={roleLabel}
          selectionMode="single" selectedKeys={matched ? [`actor:${matched.id}`] : []}
          onAction={key => {
            const raw = String(key)
            if (raw === '__clear__') {
              onChange(0)
              return
            }
            if (raw.startsWith('actor:')) {
              const next = Number(raw.slice(6))
              if (next !== actorId) onChange(next)
            }
          }}>
          <Dropdown.Section>
            <Header>{roleLabel}</Header>
            {humans.map(actor => (
              <Dropdown.Item id={`actor:${actor.id}`} key={`actor:${actor.id}`} textValue={actor.displayName}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span aria-hidden="true" className={cn(
                    'inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-semibold leading-none',
                    actor.userId ? 'bg-accent-soft text-accent-soft-foreground' : 'bg-default text-foreground',
                  )}>
                    {actorInitials(actor.displayName)}
                  </span>
                  <span className="truncate text-xs">{actor.displayName}</span>
                </span>
                <Dropdown.ItemIndicator>
                  {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
                </Dropdown.ItemIndicator>
              </Dropdown.Item>
            ))}
          </Dropdown.Section>
          {actorId ? (
            <Dropdown.Item id="__clear__" key="__clear__" textValue={t('取消指派')}>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <Eraser aria-hidden="true" className="size-3.5" />{t('取消指派')}
              </span>
            </Dropdown.Item>
          ) : null}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

export function CategoryPicker({ value, disabled, onChange }: {
  value: string
  disabled?: boolean
  onChange: (category: string) => void
}) {
  const current = value || 'uncategorized'
  const items = REQUIREMENT_CATEGORIES.filter(item => item.value !== 'uncategorized' || current === 'uncategorized')

  return (
    <Dropdown>
      <Button type="button" variant="ghost" size="sm" disabled={disabled}
        aria-label={t('类型：{0}', requirementCategoryLabel(current))}
        className={cn(triggerClass, current === 'uncategorized' && 'text-muted')}>
        <Tag aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
        <span className="truncate">{requirementCategoryLabel(current)}</span>
      </Button>
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu render={renderScrollViewport} aria-label={t('选择类型')}
          selectionMode="single" selectedKeys={[current]}
          onAction={key => {
            const raw = String(key)
            const next = raw === 'uncategorized' ? '' : raw
            if (next !== value) onChange(next)
          }}>
          {items.map(item => (
            <Dropdown.Item id={item.value} key={item.value} textValue={item.label}>
              <span className="text-xs">{item.label}</span>
              <Dropdown.ItemIndicator>
                {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
              </Dropdown.ItemIndicator>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
