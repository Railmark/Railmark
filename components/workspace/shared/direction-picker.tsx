'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t, appLocale } from '@/lib/i18n'
import { ListBox } from '@heroui/react/list-box'
import { Check, Compass, Eraser, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  useBusinessLines,
} from '@/lib/business-lines'
import { suggestedBusinessLines } from '@/lib/constants'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { cn, readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { PickerSearchField } from '@/components/ui/picker-search-field'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DirectionBadge, DirectionDot } from './direction-badge'

export function DirectionPicker({
  requirement,
  compact = false,
  className,
}: {
  requirement: Requirement
  compact?: boolean
  className?: string
}) {
  const data = useWorkspace(state => state.data)
  const saveRequirementEdit = useWorkspace(state => state.saveRequirementEdit)
  const catalog = useBusinessLines(state => state.catalog)
  const squads = useTeamStore(state => state.squads)

  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const current = normalizeDirectionName(requirement.direction)

  const options = useMemo(() => {
    const derived = deriveBusinessLines(data?.requirements ?? [], catalog)
    const names = new Set<string>(derived.lines.map(line => line.name))
    for (const squad of squads) {
      const clean = normalizeDirectionName(squad.name)
      if (clean) names.add(clean)
    }
    if (names.size === 0) {
      for (const preset of suggestedBusinessLines()) names.add(preset)
    }
    if (current) names.add(current)

    const countByName = new Map(derived.lines.map(l => [l.name, l.total]))
    return [...names].filter(name => !catalog.some(line => line.name === name && line.archivedAt))
      .sort((a, b) => (countByName.get(b) ?? 0) - (countByName.get(a) ?? 0) || a.localeCompare(b, appLocale))
      .map(name => ({ name, count: countByName.get(name) ?? 0 }))
  }, [data?.requirements, catalog, squads, current, appLocale])

  const needle = query.trim().toLowerCase()
  const filtered = options.filter(opt => !needle || opt.name.toLowerCase().includes(needle))
  const exactNew = normalizeDirectionName(query)
  const canCreateNew = Boolean(exactNew && !catalog.some(line => line.name === exactNew) && !options.some(opt => opt.name === exactNew))

  async function selectDirection(next: string): Promise<void> {
    const clean = normalizeDirectionName(next)
    setOpen(false)
    setQuery('')
    if (clean === current || busy) return
    setBusy(true)
    setError('')
    try {
      await saveRequirementEdit(requirement.id, {
        direction: clean, businessLineId: catalog.find(line => line.name === clean)?.id ?? 0, revision: requirement.revision,
      })
    } catch (problem) {
      setError(readableError(problem))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn('min-w-0', className)}>
      <Popover open={open} onOpenChange={next => {
        setOpen(next)
        if (!next) setQuery('')
      }}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy || !!requirement.parentId}
            isPending={busy}
            tooltip={t('业务线：{0}', current || t('未归属'))}
            aria-label={t('修改业务线（当前：{0}）', current || t('未归属'))}
            className={cn(
              current
                ? (compact
                    ? 'group h-auto min-h-0 max-w-36 rounded-full !bg-transparent p-0 hover:!bg-transparent data-[hovered=true]:!bg-transparent data-[pressed=true]:!bg-transparent active:!bg-transparent'
                    : 'group h-auto min-h-0 max-w-full justify-start rounded-full !bg-transparent p-0 hover:!bg-transparent data-[hovered=true]:!bg-transparent data-[pressed=true]:!bg-transparent active:!bg-transparent')
                : (compact ? 'h-6 max-w-36 rounded-full px-1.5 text-xs font-normal' : '-ms-1.5 h-7 max-w-full justify-start px-1.5 text-xs'),
            )}
          >
            {current ? (
              <DirectionBadge disableTip interactive direction={current} className="max-w-full" />
            ) : (
              <span className="inline-flex items-center gap-1 text-muted">
                <Compass aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{t('分配业务线')}</span>
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent placement={compact ? 'bottom end' : 'bottom start'} className="w-64 overflow-hidden p-0">
          <div className="border-b border-separator px-2.5 py-2">
            <PickerSearchField
              label={t('搜索或新建业务线')}
              placeholder={t('搜索或输入新业务线名称…')}
              value={query}
              onChange={event => setQuery(event.target.value)}
              bare
              autoFocus
            />
          </div>
          <ListBox render={renderScrollViewport}
            aria-label={t('选择业务线')}
            selectionMode="none"
            className="workspace-list max-h-60 p-1.5"
            renderEmptyState={() => <p className="px-2 py-3 text-center text-xs text-muted">{t('输入名称即可新建业务线')}</p>}
            onAction={key => {
              const id = String(key)
              if (id === '__clear__') void selectDirection('')
              else if (id === '__create__') void selectDirection(exactNew)
              else if (id.startsWith('dir:')) void selectDirection(id.slice(4))
            }}
          >
            {filtered.map(opt => (
              <ListBox.Item key={`dir:${opt.name}`} id={`dir:${opt.name}`} textValue={opt.name}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <DirectionDot direction={opt.name} />
                  <span className="truncate text-xs font-medium">{opt.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {opt.count > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-muted">{opt.count}</span>
                  )}
                  {current === opt.name && <Check aria-hidden="true" className="size-3.5 text-accent" />}
                </span>
              </ListBox.Item>
            ))}
            {canCreateNew && (
              <ListBox.Item id="__create__" textValue={t('新建业务线 {0}', exactNew)}>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-accent">
                  <Plus aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate text-xs font-medium">{t('新建并归入「{0}」', exactNew)}</span>
                </span>
              </ListBox.Item>
            )}
            {current && (
              <ListBox.Item id="__clear__" textValue={t('取消业务线归属')}>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted">
                  <Eraser aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="text-xs">{t('取消业务线归属')}</span>
                </span>
              </ListBox.Item>
            )}
          </ListBox>
        </PopoverContent>
      </Popover>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  )
}
