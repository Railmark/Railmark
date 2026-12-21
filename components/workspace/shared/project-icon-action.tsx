import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

export function ProjectIconAction({ label, tooltipSide, size = 'icon-sm', ...props }: ComponentProps<typeof Button> & {
  label: string
  tooltipSide?: ComponentProps<typeof TooltipContent>['side']
}) {
  return (
    <Tooltip delayDuration={300} disableHoverableContent>
      <TooltipTrigger asChild>
        <Button type="button" size={size} variant="ghost" aria-label={label} {...props} />
      </TooltipTrigger>
      <TooltipContent side={tooltipSide} sideOffset={5} className="max-w-80 wrap-anywhere">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
