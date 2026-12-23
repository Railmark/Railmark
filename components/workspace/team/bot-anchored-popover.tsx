'use client'

import { Popover } from '@heroui/react/popover'
import type { PropsWithChildren, RefObject } from 'react'
import { ScrollViewport } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import styles from './team-bots-popovers.module.scss'

export function BotAnchoredPopover({ open, anchor, placement = 'bottom start', label, className, onClose, children }: PropsWithChildren<{
  open: boolean
  anchor: RefObject<HTMLElement | null>
  placement?: 'bottom start' | 'bottom end' | 'top start'
  label: string
  className?: string
  onClose: () => void
}>) {
  return (
    <Popover isOpen={open} onOpenChange={next => { if (!next) onClose() }}>
      <Popover.Trigger className="hidden" aria-hidden="true" tabIndex={-1} />
      <Popover.Content triggerRef={anchor} restoreFocus={anchor} placement={placement} offset={8} containerPadding={10}
        className={cn(styles.popoverTheme, styles.anchoredPopover, className)}>
        <Popover.Dialog aria-label={label} className={styles.anchoredDialog}>
          <ScrollViewport className={styles.popoverScroll}>{children}</ScrollViewport>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}
