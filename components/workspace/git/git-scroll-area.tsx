import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { ScrollArea } from '@/components/ui/scroll-area'

export function GitScrollArea({ className, viewportProps, horizontal, bothAxes, ...props }: ComponentProps<typeof ScrollArea>) {
  const dual = bothAxes ?? horizontal
  return (
    <ScrollArea
      {...props}
      scrollbarSize="thin"
      bothAxes={dual}
      horizontal={false}
      className={cn('min-h-0 min-w-0', className)}
      viewportProps={{
        size: 0,
        ...viewportProps,
        className: cn(dual && 'overflow-auto!', viewportProps?.className),
      }}
    />
  )
}
