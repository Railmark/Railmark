'use client'

import { Header } from '@heroui/react/header'
import { ListBox } from '@heroui/react/list-box'
import { Select as HeroSelect } from '@heroui/react/select'
import { ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { renderScrollViewport } from './scroll-area'
import { Tip } from './tip'

type RootProps = { 'aria-label'?: string, 'aria-labelledby'?: string, className?: string, children: ReactNode, value?: string, defaultValue?: string, disabled?: boolean,
  open?: boolean, onOpenChange?: (open: boolean) => void, onValueChange?: (value: string) => void }

export function Select({ value, defaultValue, disabled, open, onValueChange, className, ...props }: RootProps) {
  return <HeroSelect variant="secondary" className={cn('gap-0!', className)} value={value} defaultValue={defaultValue} isDisabled={disabled} isOpen={open}
    onChange={key => { if (key !== null) onValueChange?.(String(key)) }} {...props} />
}
export function SelectTrigger({ children, size, disabled, title, className, ...props }: Omit<ComponentProps<typeof HeroSelect.Trigger>, 'children'> & {
  children?: ReactNode, size?: 'sm' | 'default', disabled?: boolean, title?: string,
}) {
  const trigger = (
    <HeroSelect.Trigger isDisabled={disabled} className={cn('items-center justify-between gap-2', className)} {...props}>
      {children}
      <HeroSelect.Indicator className="size-4 shrink-0"><ChevronDown aria-hidden="true" /></HeroSelect.Indicator>
    </HeroSelect.Trigger>
  )
  return title ? <Tip content={title} disabled={disabled}>{trigger}</Tip> : trigger
}
export function SelectValue({ placeholder, children, className, ...props }: ComponentProps<typeof HeroSelect.Value> & { placeholder?: string }) {
  return <HeroSelect.Value className={cn('min-w-0 truncate', className)} {...props}>{children ? <span className="flex items-center gap-2">{children as ReactNode}</span> : placeholder ? ({ isPlaceholder, defaultChildren }) => isPlaceholder ? placeholder : defaultChildren : undefined}</HeroSelect.Value>
}
export function SelectContent({ children, align = 'start', position, className, ...props }: ComponentProps<typeof HeroSelect.Popover> & {
  align?: 'start' | 'end' | 'center', position?: string,
}) {
  return <HeroSelect.Popover placement={align === 'center' ? 'bottom' : `bottom ${align}`}
    className={cn('overflow-hidden!', className)} {...props}>
    <ListBox render={renderScrollViewport} className="max-h-[inherit] scroll-py-1 overscroll-contain">{children}</ListBox>
  </HeroSelect.Popover>
}
export function SelectItem({ value, disabled, title, ...props }: Omit<ComponentProps<typeof ListBox.Item>, 'id'> & {
  value: string, disabled?: boolean, title?: string,
}) {
  const item = <ListBox.Item id={value} isDisabled={disabled} {...props} />
  return title ? <Tip content={title} disabled={disabled}>{item}</Tip> : item
}
export const SelectGroup = ListBox.Section
export const SelectLabel = Header
