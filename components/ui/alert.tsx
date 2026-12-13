'use client'
import { Alert as HeroAlert } from '@heroui/react/alert'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export function Alert({
  variant,
  className,
  children,
  ...props
}: ComponentProps<'div'> & { variant?: 'default' | 'destructive' }) {
  const destructive = variant === 'destructive'
  return (
    <HeroAlert
      status={destructive ? 'danger' : 'default'}
      className={cn(
        '!rounded-[var(--rm-radius-xl)] border px-3 py-2 shadow-none items-center gap-2.5 text-xs',
        destructive
          ? 'border-danger/35 !bg-danger/10 text-danger-soft-foreground'
          : 'border-border/70 !bg-[var(--surface-lane)] text-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </HeroAlert>
  )
}

export const AlertIndicator = HeroAlert.Indicator
export const AlertContent = HeroAlert.Content
export const AlertTitle = HeroAlert.Title
export const AlertDescription = HeroAlert.Description
