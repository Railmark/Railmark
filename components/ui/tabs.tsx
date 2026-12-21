'use client'
import { ScrollViewport } from './scroll-area'
import { Tabs as HeroTabs, tabsVariants } from '@heroui/react/tabs'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
export function Tabs({ value, defaultValue, onValueChange, ...props }: Omit<ComponentProps<typeof HeroTabs>, 'selectedKey'> & {
  value?: string, defaultValue?: string, onValueChange?: (value: string) => void,
}) {
  return <HeroTabs selectedKey={value} defaultSelectedKey={defaultValue} onSelectionChange={key => onValueChange?.(String(key))} {...props} />
}
export function TabsList({ children, variant, className, ...props }: Omit<ComponentProps<typeof HeroTabs.List>, 'children'> & {
  children: ReactNode, variant?: string,
}) {
  const responsiveFull = Boolean(className && /\bw-full\b/.test(className))
  return (
    <ScrollViewport orientation="horizontal" size={6}
      className={tabsVariants().tabListContainer({ className: cn(!responsiveFull && 'w-fit max-w-full') })}>
      <HeroTabs.List className={cn(!responsiveFull && 'w-fit!', className)} {...props}>{children}</HeroTabs.List>
    </ScrollViewport>
  )
}
export function TabsTrigger({ value, children, disabled, className, ...props }: Omit<ComponentProps<typeof HeroTabs.Tab>, 'id' | 'children'> & { value: string, children: ReactNode, disabled?: boolean }) {
  return (
    <HeroTabs.Tab
      isDisabled={disabled}
      id={value}
      {...props}
      className={cn('w-auto shrink-0 gap-1.5 whitespace-nowrap', className)}
    >
      {children}
      <HeroTabs.Indicator />
    </HeroTabs.Tab>
  )
}
export function TabsContent({ value, ...props }: Omit<ComponentProps<typeof HeroTabs.Panel>, 'id'> & { value: string }) {
  return <HeroTabs.Panel id={value} {...props} />
}
