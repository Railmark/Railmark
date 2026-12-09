import type { ReactNode } from 'react'
import { cn } from '../../../lib/utils'

export function SectionHeader({ id, icon, title, meta, actions, className }: {
  id?: string
  icon?: ReactNode
  title: string
  meta?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2', className)}>
      <h2 id={id} className="flex items-center gap-1.5 text-[length:var(--text-heading-section)] font-semibold tracking-tight">
        {icon}
        <span>{title}</span>
        {meta}
      </h2>
      {actions}
    </div>
  )
}
