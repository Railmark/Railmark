'use client'
import { t } from '../../lib/i18n'
import { Description } from '@heroui/react/description'
import { Drawer } from '@heroui/react/drawer'
import { X } from 'lucide-react'
import { Children, cloneElement, isValidElement } from 'react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { interactOutsideGuard, useOverlayLifecycle } from './overlay-lifecycle'
import type { OverlayEvents } from './overlay-lifecycle'

export function Sheet({ open, ...props }: Omit<ComponentProps<typeof Drawer>, 'isOpen'> & { open?: boolean }) {
  return <Drawer isOpen={open} {...props} />
}
export function SheetClose({ children }: { children: ReactNode, asChild?: boolean }) {
  const child = Children.only(children)
  return isValidElement(child) ? cloneElement(child as ReactElement<{ slot?: string }>, { slot: 'close' }) : null
}
export function SheetContent({ children, className, overlayClassName, overlayState, side = 'right', showCloseButton = true,
  onOpenAutoFocus, onCloseAutoFocus, onInteractOutside, onEscapeKeyDown, ...props }: Omit<ComponentProps<'div'>, 'role'> & OverlayEvents & { role?: 'dialog' | 'alertdialog' } & {
  side?: 'left' | 'right' | 'top' | 'bottom', showCloseButton?: boolean, overlayClassName?: string,
  overlayState?: Pick<ComponentProps<typeof Drawer.Backdrop>, 'isOpen' | 'onOpenChange'>,
}) {
  const lateral = side === 'left' || side === 'right'
  return <Drawer.Backdrop {...overlayState} shouldCloseOnInteractOutside={interactOutsideGuard(onInteractOutside)} className={overlayClassName}>
    <Drawer.Content placement={side} className={lateral ? 'p-(--workspace-gap)' : undefined}>
      <SheetSurface className={cn(lateral && 'data-[placement]:rounded-3xl', className)} onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus} {...props}>
        <div className="contents" onKeyDownCapture={event => {
          if (event.key === 'Escape') onEscapeKeyDown?.(event.nativeEvent)
        }}>
          {children}
        </div>
        {showCloseButton && <Drawer.CloseTrigger aria-label={t('关闭')}><X aria-hidden="true" /></Drawer.CloseTrigger>}
      </SheetSurface>
    </Drawer.Content>
  </Drawer.Backdrop>
}
function SheetSurface({ onOpenAutoFocus, onCloseAutoFocus, ...props }: ComponentProps<typeof Drawer.Dialog> & OverlayEvents) {
  useOverlayLifecycle({ onOpenAutoFocus, onCloseAutoFocus })
  return <Drawer.Dialog {...props} />
}
export const SheetHeader = Drawer.Header
export const SheetFooter = Drawer.Footer
export const SheetTitle = Drawer.Heading
export const SheetDescription = Description
