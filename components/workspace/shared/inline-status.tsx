import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { useId, useState } from 'react'
import { REQUIREMENT_STATES, STATES, requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { StateGlyph, StateLabel } from './status'
import { useAsyncAction } from './use-async-action'

export function InlineStatus({ label, state, onSave, hint, className, states = STATES, compact = false, plain = false }: {
  label: string
  hint?: string
  state: string
  onSave: (state: string) => Promise<void>
  className?: string
  states?: readonly { id: string, label: string }[]
  compact?: boolean
  plain?: boolean
}) {
  const errorId = useId()
  const { busy, error, pending, run } = useAsyncAction()
  const [open, setOpen] = useState(false)

  function save(value: string): void {
    if (value === state) return
    void run(() => onSave(value))
  }

  const isChip = !compact && !plain
  return (
    <div className="inline-flex min-w-0 flex-col items-start">
      <Dropdown isOpen={open} onOpenChange={value => { if (!value || !pending.current) setOpen(value) }}>
        <Button type="button" variant="ghost" size={compact ? 'icon-sm' : plain ? 'xs' : undefined} aria-label={label} tooltip={hint} disabled={busy}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            isChip && 'group h-auto min-h-0 rounded-full !bg-transparent p-0 hover:!bg-transparent data-[hovered=true]:!bg-transparent data-[pressed=true]:!bg-transparent active:!bg-transparent [&_span[data-slot=chip]]:transition-[filter] hover:[&_span[data-slot=chip]]:brightness-112 data-[hovered=true]:[&_span[data-slot=chip]]:brightness-112',
            className,
          )}>
          {busy ? (compact ? <Spinner /> : <><Spinner />{t('保存中')}</>) : (compact ? <StateGlyph state={state} /> : <StateLabel state={state} plain={plain} />)}
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu render={renderScrollViewport} aria-label={label} selectionMode="single" selectedKeys={[state]}
            onAction={key => save(String(key))}>
            {states.map(item => (
              <Dropdown.Item id={item.id} key={item.id} textValue={item.label}>
                <span className="flex min-w-0 flex-1 items-center"><StateLabel state={item.id} plain /></span>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
            ))}
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      {error && <p id={errorId} role="alert" className="max-w-36 text-xs text-danger wrap-anywhere">{error}</p>}
    </div>
  )
}

export function RequirementStatusPicker({ requirement, className, compact = false, plain = false }: {
  requirement: Requirement
  className?: string
  compact?: boolean
  plain?: boolean
}) {
  const update = useWorkspace(state => state.updateRequirementState)
  return <InlineStatus label={t('修改「{0}」的需求状态', requirement.title)} state={requirement.state}
    states={REQUIREMENT_STATES} compact={compact} plain={plain}
    hint={compact ? t('状态：{0}', requirementStateLabel(requirement.state)) : t('需求状态单独维护，不会同时修改各项目的交付状态。')}
    className={className} onSave={state => update(requirement.id, state, requirement.revision)} />
}
