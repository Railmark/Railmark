import type { ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { Card } from '../../ui/card'
import styles from './empty-panel.module.scss'

export function EmptyPanel({
  variant = 'page',
  icon,
  title,
  body,
  action,
  className,
}: {
  variant?: 'page' | 'inline'
  icon?: ReactNode
  title: string
  body?: string
  action?: ReactNode
  className?: string
}) {
  const inline = variant === 'inline'
  return (
    <Card variant="secondary" aria-label={title} className={cn('shadow-none', inline ? styles.inline : styles.page, className)}>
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
