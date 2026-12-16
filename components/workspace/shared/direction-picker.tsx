'use client'

import { ListBox } from '@heroui/react/list-box'
import { Check, Compass, Eraser, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import {
  deriveBusinessLines,
  normalizeDirectionName,
  useBusinessLines,
} from '../../../lib/business-lines'
import { SUGGESTED_BUSINESS_LINES } from '../../../lib/constants'
import { isDesktopRuntime } from '../../../lib/cloud/runtime'
import { useTeamStore } from '../../../lib/cloud/team-store'
import type { Project, ProjectLink, Requirement } from '../../../lib/mygo'
import { cn, readableError } from '../../../lib/utils'
import { isCloudWorkspaceActive } from '../../../lib/workspace-adapter'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { PickerSearchField } from '../../ui/picker-search-field'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import { DirectionBadge, DirectionDot } from './direction-badge'

function buildFallbackLinks(projects: Project[]): ProjectLink[] {
  const first = projects.find(p => p.directories.length > 0)
  const dir = first?.directories[0]
  if (!first || !dir) return []
  return [{
    directoryId: dir.id,
    projectId: first.id,
    projectName: first.name,
    path: dir.path,
    group: (first.defaultGroup as 'frontend' | 'backend') || 'frontend',
    state: 'todo',
    branch: '',
    baseBranch: first.defaultBaseBranch || '',
    pushTarget: '',
  }]
}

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
  const upsertLine = useBusinessLines(state => state.upsertLine)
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
      for (const preset of SUGGESTED_BUSINESS_LINES) names.add(preset)
    }
    if (current) names.add(current)

    const countByName = new Map(derived.lines.map(l => [l.name, l.total]))
    return [...names]
      .sort((a, b) => (countByName.get(b) ?? 0) - (countByName.get(a) ?? 0) || a.localeCompare(b, 'zh-CN'))
      .map(name => ({ name, count: countByName.get(name) ?? 0 }))
  }, [data?.requirements, catalog, squads, current])

  const needle = query.trim().toLowerCase()
  const filtered = options.filter(opt => !needle || opt.name.toLowerCase().includes(needle))
  const exactNew = normalizeDirectionName(query)
  const canCreateNew = Boolean(exactNew && !options.some(opt => opt.name === exactNew))

  async function selectDirection(next: string): Promise<void> {
    const clean = normalizeDirectionName(next)
    setOpen(false)
    setQuery('')
    if (clean === current || busy) return
    setBusy(true)
    setError('')
    try {
      if (clean) upsertLine({ name: clean })
      const needsDesktopProject =
        isDesktopRuntime() && !isCloudWorkspaceActive() && requirement.parentId === 0 && requirement.projects.length === 0
      const fallback = needsDesktopProject ? buildFallbackLinks(data?.projects ?? []) : undefined
      await saveRequirementEdit(requirement.id, {
        direction: clean,
        ...(fallback && fallback.length > 0 ? { projects: fallback } : {}),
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
            disabled={busy}
            aria-label={`修改业务线（当前：${current || '未归属'}）`}
            className={cn(
              compact ? 'h-6 max-w-36 px-1 text-xs' : '-ms-1.5 h-7 max-w-full justify-start px-1.5 text-xs',
            )}
          >
            {current ? (
              <DirectionBadge direction={current} className="max-w-full" />
            ) : (
              <span className="inline-flex items-center gap-1 text-muted">
                <Compass aria-hidden="true" className="size-3.5 shrink-0" />
                <span>分配业务线</span>
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent placement={compact ? 'bottom end' : 'bottom start'} className="w-64 overflow-hidden p-0">
          <div className="border-b border-separator px-2.5 py-2">
            <PickerSearchField
              label="搜索或新建业务线"
              placeholder="搜索或输入新业务线名称…"
              value={query}
              onChange={event => setQuery(event.target.value)}
              bare
              autoFocus
            />
          </div>
          <ListBox
            aria-label="选择业务线"
            selectionMode="none"
            className="workspace-list max-h-60 overflow-y-auto p-1.5 scrollbar"
            renderEmptyState={() => <p className="px-2 py-3 text-center text-xs text-muted">输入名称即可新建业务线</p>}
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
              <ListBox.Item id="__create__" textValue={`新建业务线 ${exactNew}`}>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-accent">
                  <Plus aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="truncate text-xs font-medium">新建并归入「{exactNew}」</span>
                </span>
              </ListBox.Item>
            )}
            {current && (
              <ListBox.Item id="__clear__" textValue="取消业务线归属">
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-muted">
                  <Eraser aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="text-xs">取消业务线归属</span>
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
