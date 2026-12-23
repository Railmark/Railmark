import { t } from '@/lib/i18n'
import { Chip } from '@heroui/react/chip'
import { Circle, CircleCheck, CircleDashed, CircleDot, CircleDotDashed, CircleX, Eye } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { requirementCategoryLabel, requirementStateLabel } from '@/lib/constants'
import { cn } from '@/lib/utils'

type StatusColor = 'default' | 'accent' | 'warning' | 'success' | 'danger'

const treatments: Record<string, { Icon: LucideIcon, color: StatusColor, iconClass: string }> = {
  backlog: { Icon: CircleDotDashed, color: 'default', iconClass: 'text-muted-foreground' },
  todo: { Icon: Circle, color: 'default', iconClass: 'text-muted-foreground' },
  in_progress: { Icon: CircleDot, color: 'accent', iconClass: 'text-accent' },
  in_review: { Icon: Eye, color: 'accent', iconClass: 'text-accent' },
  testing: { Icon: CircleDashed, color: 'warning', iconClass: 'text-warning' },
  done: { Icon: CircleCheck, color: 'success', iconClass: 'text-success' },
  canceled: { Icon: CircleX, color: 'danger', iconClass: 'text-muted-foreground' },
}

export function Status({ state }: { state: string }) {
  return <StateLabel state={state} />
}

export function StateGlyph({ state, className }: { state: string, className?: string }) {
  const { Icon, iconClass } = treatments[state] ?? treatments.todo
  return <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', iconClass, className)} />
}

export function StateLabel({ state, plain = false }: { state: string, plain?: boolean }) {
  const { Icon, color } = treatments[state] ?? treatments.todo
  const label = requirementStateLabel(state)
  if (plain) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs">
        <StateGlyph state={state} />
        <span>{label}</span>
      </span>
    )
  }
  return <StatusChip icon={Icon} color={color} label={label} />
}

export function RequirementCategory({ category }: { category: string }) {
  return (
    <span className="inline-flex h-[18px] items-center rounded-full border border-border-subtle px-2 text-[10.5px] leading-none font-normal text-muted">
      {requirementCategoryLabel(category)}
    </span>
  )
}

export function VersionStatus({ state }: { state: string }) {
  const open = state === 'open'
  return (
    <Chip size="sm" variant="soft" color={open ? 'accent' : 'success'} className="px-2">
      <Chip.Label>{open ? t('进行中') : t('已发布')}</Chip.Label>
    </Chip>
  )
}

function StatusChip({ icon: Icon, color, label }: { icon: LucideIcon, color: StatusColor, label: string }) {
  return (
    <Chip size="sm" variant="soft" color={color} className="gap-1.5 px-2">
      <Icon aria-hidden="true" className="size-3 shrink-0" />
      <Chip.Label>{label}</Chip.Label>
    </Chip>
  )
}
