'use client'

import { Dropdown } from '@heroui/react/dropdown'
import { AlertCircle, Minus, SignalHigh, SignalLow, SignalMedium } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PRIORITIES, priorityLabel } from '../../../lib/constants'
import type { Requirement } from '../../../lib/mygo'
import { cn } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { Spinner } from '../../ui/spinner'
import { useAsyncAction } from './use-async-action'

const priorityMeta: Record<string, { Icon: LucideIcon, className: string }> = {
  urgent: { Icon: AlertCircle, className: 'text-danger' },
  high: { Icon: SignalHigh, className: 'text-warning' },
  medium: { Icon: SignalMedium, className: 'text-foreground' },
  low: { Icon: SignalLow, className: 'text-muted' },
  none: { Icon: Minus, className: 'text-muted/60' },
}

export function PriorityGlyph({ priority, className }: { priority: string, className?: string }) {
  const { Icon, className: tone } = priorityMeta[priority] ?? priorityMeta.none
  return <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', tone, className)} />
}

export function PriorityLabel({ priority }: { priority: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <PriorityGlyph priority={priority} />
      <span>{priorityLabel(priority)}</span>
    </span>
  )
}

export function PriorityPicker({ requirement, compact = false, className }: {
  requirement: Requirement
  compact?: boolean
  className?: string
}) {
  const updateMeta = useWorkspace(state => state.updateRequirementMeta)
  const { busy, error, run } = useAsyncAction()
  const current = requirement.priority || 'none'

  function save(next: string): void {
    if (next === current) return
    void run(() => updateMeta(requirement.id, {
      priority: next,
      assignee: requirement.assignee ?? '',
      labels: requirement.labels ?? [],
    }))
  }

  return (
    <div className="min-w-0">
      <Dropdown>
        <Button type="button" variant="ghost" size={compact ? 'icon-sm' : 'xs'} disabled={busy}
          aria-label={`修改优先级（当前：${priorityLabel(current)}）`} title={`优先级：${priorityLabel(current)}`}
          className={className}>
          {busy ? <Spinner /> : compact ? <PriorityGlyph priority={current} /> : <PriorityLabel priority={current} />}
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu aria-label="选择优先级" selectionMode="single" selectedKeys={[current]}
            onAction={key => save(String(key))}>
            {PRIORITIES.map(item => (
              <Dropdown.Item id={item.id} key={item.id} textValue={item.label}>
                <PriorityLabel priority={item.id} />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  )
}
