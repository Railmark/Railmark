'use client'

import { motion } from 'motion/react'
import { cn } from '@/lib/utils'
import { WORKSPACE_EASE } from './view-transition'
import styles from './segmented-control.module.scss'

export interface SegmentedOption<T extends string> {
  key: T
  label: string
}

export function SegmentedControl<T extends string>({
  ariaLabel,
  value,
  options,
  layoutId,
  className,
  onChange,
}: {
  ariaLabel: string
  value: T
  options: SegmentedOption<T>[]
  layoutId: string
  className?: string
  onChange: (next: T) => void
}) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cn(styles.track, className)}>
      {options.map(item => {
        const active = value === item.key
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.key)}
            className={styles.tab}
            data-active={active || undefined}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ duration: 0.2, ease: WORKSPACE_EASE }}
                className={styles.pill}
              />
            )}
            <span className={styles.label}>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
