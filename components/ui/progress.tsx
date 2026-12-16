'use client'
import { ProgressBar } from '@heroui/react/progress-bar'
import type { ComponentProps } from 'react'
export function Progress({ value = 0, ...props }: Omit<ComponentProps<typeof ProgressBar>, 'children'>) {
  return (
    <ProgressBar value={value} {...props}>
      <ProgressBar.Track className="border border-border/75 bg-foreground/10 dark:border-white/15 dark:bg-white/16">
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  )
}
