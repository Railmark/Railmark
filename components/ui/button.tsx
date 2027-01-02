'use client'

import { Button as HeroButton, buttonVariants as heroButtonVariants } from '@heroui/react/button'
import { Children, cloneElement, isValidElement } from 'react'
import type { ComponentProps, ReactElement } from 'react'
import { cn } from '@/lib/utils'
import { Spinner } from './spinner'
import { Tip } from './tip'

const variants = { default: 'primary', destructive: 'danger', outline: 'outline', secondary: 'secondary', ghost: 'ghost', link: 'ghost' } as const
const sizes = { default: 'sm', xs: 'sm', sm: 'sm', lg: 'lg', icon: 'sm', 'icon-xs': 'sm', 'icon-sm': 'sm', 'icon-lg': 'lg' } as const
const sizeClasses: Record<keyof typeof sizes, string> = {
  default: 'h-8.5 gap-1.5 px-3.5',
  sm: 'h-8 gap-1.5 px-3',
  xs: 'h-7 gap-1 px-2.5 text-xs [&_svg]:size-3.5',
  lg: '',
  icon: 'size-8.5',
  'icon-sm': 'size-8',
  'icon-xs': 'size-6.5 [&_svg]:size-3.5',
  'icon-lg': '',
}

type ButtonProps = Omit<ComponentProps<'button'>, 'value'> & {
  variant?: keyof typeof variants
  size?: keyof typeof sizes
  asChild?: boolean
  isPending?: boolean
  tooltip?: string
}

export function buttonVariants({ variant = 'default', size = 'default', className }: {
  variant?: keyof typeof variants, size?: keyof typeof sizes, className?: string,
} = {}) {
  return heroButtonVariants({ variant: variants[variant], size: sizes[size], isIconOnly: size.startsWith('icon'), className: cn(sizeClasses[size], className) })
}

// Preserve the app's event and sizing API while HeroUI owns visual states and dimensions.
export function Button({ variant = 'default', size = 'default', asChild, children, disabled, isPending, title, tooltip, tabIndex, className, ...props }: ButtonProps) {
  const tip = tooltip ?? title
  if (asChild) {
    const child = Children.only(children)
    if (!isValidElement(child)) return null
    const element = child as ReactElement<ComponentProps<'a'>>
    const cloned = cloneElement(element, { ...props, ...element.props, className: buttonVariants({ variant, size, className: cn(sizeClasses[size], className) }) } as ComponentProps<'a'>)
    return tip && !disabled ? <Tip content={tip}>{cloned}</Tip> : cloned
  }
  // Pending keeps the idle content in layout so the button and its neighbors never shift.
  const button = <HeroButton {...(props as ComponentProps<typeof HeroButton>)}
    aria-label={props['aria-label'] ?? tip} excludeFromTabOrder={tabIndex === -1} size={sizes[size]} variant={variants[variant]} isIconOnly={size.startsWith('icon')}
    className={cn(sizeClasses[size], isPending && 'relative', className)} isDisabled={disabled} isPending={isPending}>{isPending
      ? <>
          <span className="inline-flex items-center gap-1.5 opacity-0">{children}</span>
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center"><Spinner color="current" /></span>
        </>
      : children}</HeroButton>
  return tip ? <Tip content={tip} disabled={Boolean(disabled || isPending)}>{button}</Tip> : button
}
