'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { AlertCircle, ArrowDown, Minus, SignalHigh, SignalMedium } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PRIORITIES, priorityLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAsyncAction } from './use-async-action'

const priorityMeta: Record<string, { Icon: LucideIcon, className: string, pillClass: string, short: string }> = {
  urgent: { Icon: AlertCircle, className: 'text-danger', pillClass: 'bg-danger-soft text-danger-soft-foreground', get short() { return t('紧急') } },
  high: { Icon: SignalHigh, className: 'text-warning', pillClass: 'bg-warning-soft text-warning-soft-foreground', get short() { return t('高') } },
  medium: { Icon: SignalMedium, className: 'text-foreground', pillClass: 'bg-default/60 text-muted', get short() { return t('中') } },
  low: { Icon: ArrowDown, className: 'text-foreground/70', pillClass: 'bg-default/40 text-muted', get short() { return t('低') } },
  none: { Icon: Minus, className: 'text-muted/75', pillClass: 'bg-transparent px-1.5 text-muted/75 hover:bg-default/50', get short() { return t('无') } },
}

export function PriorityGlyph({ priority, className }: { priority: string, className?: string }) {
  const { Icon, className: tone } = priorityMeta[priority] ?? priorityMeta.none
  return <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', tone, className)} />
}

export function PriorityLabel({ priority }: { priority: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs', priority === 'none' && 'text-muted')}>
      <PriorityGlyph priority={priority} />
      <span>{priorityLabel(priority)}</span>
    </span>
  )
}

export function PriorityPicker({ requirement, compact = false, pill = false, className }: {
  requirement: Requirement
  compact?: boolean
  pill?: boolean
  className?: string
}) {
  const saveEdit = useWorkspace(state => state.saveRequirementEdit)
  const { busy, error, run } = useAsyncAction()
  const current = requirement.priority || 'none'
  const meta = priorityMeta[current] ?? priorityMeta.none

  function save(next: string): void {
    if (next === current) return
    void run(async () => { await saveEdit(requirement.id, { priority:next, revision:requirement.revision }) })
  }

  return (
    <div className="inline-flex min-w-0 flex-col items-start">
      <Dropdown>
        <Button
          type="button"
          variant="ghost"
          size={pill ? 'xs' : compact ? 'icon-sm' : 'xs'}
          disabled={busy}
          aria-label={t('修改优先级（当前：{0}）', priorityLabel(current))}
          tooltip={t('优先级：{0}', priorityLabel(current))}
          className={pill ? cn('h-5 min-w-10 justify-center rounded-full px-2 text-[11px] font-medium', meta.pillClass, className) : className}
        >
          {busy ? <Spinner /> : pill ? (current === 'none' ? <PriorityGlyph priority="none" /> : meta.short) : compact ? <PriorityGlyph priority={current} /> : <PriorityLabel priority={current} />}
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu render={renderScrollViewport} aria-label={t('选择优先级')} selectionMode="single" selectedKeys={[current]}
            onAction={key => save(String(key))}>
            {PRIORITIES.map(item => (
              <Dropdown.Item id={item.id} key={item.id} textValue={item.label}>
                <span className="flex min-w-0 flex-1 items-center">
                  <PriorityLabel priority={item.id} />
                </span>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  )
}
