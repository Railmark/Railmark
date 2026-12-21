import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import styles from './empty-panel.module.scss'

export function EmptyPanel({
  variant = 'page',
  surface = 'secondary',
  icon,
  title,
  body,
  action,
  className,
}: {
  variant?: 'page' | 'inline'
  surface?: 'secondary' | 'outline'
  icon?: ReactNode
  title: string
  body?: string
  action?: ReactNode
  className?: string
}) {
  const inline = variant === 'inline'
  const isOutline = surface === 'outline'
  return (
    <Card
      variant={isOutline ? 'default' : 'secondary'}
      aria-label={title}
      className={cn(
        'rounded-xl shadow-none',
        isOutline ? 'border border-dashed border-border bg-transparent' : 'border border-border/75',
        inline ? styles.inline : styles.page,
        className,
      )}>
      {icon && (
        <div aria-hidden="true" className={inline ? styles.iconBadgeInline : styles.iconBadge}>
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <h3 className={inline ? styles.titleInline : styles.title}>{title}</h3>
        {body && <p className={styles.body}>{body}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </Card>
  )
}
