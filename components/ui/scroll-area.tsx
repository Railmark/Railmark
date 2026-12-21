'use client'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function ScrollViewport({ size = 8, ...props }: ComponentProps<typeof ScrollShadow>) {
  return <ScrollShadow data-slot="scroll-area-viewport" size={size} {...props} />
}

// Use the collection's own element so React Aria keeps its focus and scroll ref.
export function renderScrollViewport(props: ComponentProps<'div'>) {
  return <ScrollViewport {...props} />
}

export function ScrollArea({ children, className, viewportProps, horizontal, type = 'hover', scrollbarSize, scrollHideDelay, ...props }:
  ComponentProps<'div'> & {
    viewportProps?: Omit<ComponentProps<typeof ScrollShadow>, 'children' | 'orientation'>,
    horizontal?: boolean, type?: 'hover' | 'auto' | 'always' | 'scroll',
    scrollHideDelay?: number, scrollbarSize?: 'default' | 'thin',
  }) {
  const showScrollbarOnHover = type === 'hover'
  return <div data-slot="scroll-area" data-scrollbar={scrollbarSize ?? (showScrollbarOnHover ? 'thin' : undefined)}
    className={cn('relative min-h-0 min-w-0', className)} {...props}>
    <ScrollViewport size={40} {...viewportProps} orientation={horizontal ? 'horizontal' : 'vertical'}
      className={cn('size-full overscroll-none', viewportProps?.className)}
      data-scrollbar-visibility={showScrollbarOnHover ? undefined : 'always'}>{children}</ScrollViewport>
  </div>
}
