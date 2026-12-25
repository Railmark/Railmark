'use client'
import { t } from '@/lib/i18n'
import { Description } from '@heroui/react/description'
import { Drawer } from '@heroui/react/drawer'
import { X } from 'lucide-react'
import { Children, cloneElement, createContext, isValidElement, useContext } from 'react'
import type { ComponentProps, ReactElement, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { interactOutsideGuard, useControlledOverlayMount, useOverlayLifecycle } from './overlay-lifecycle'
import type { OverlayEvents } from './overlay-lifecycle'

const StandaloneSheetCtx = createContext<{ open?: boolean, defaultOpen?: boolean, onOpenChange?: (isOpen: boolean) => void } | null>(null)

export function Sheet({ open, defaultOpen, onOpenChange, children, ...props }: Omit<ComponentProps<typeof Drawer>, 'isOpen'> & {
  open?: boolean, defaultOpen?: boolean,
}) {
  const hasTrigger = Children.toArray(children).some(c => isValidElement(c) && c.type !== SheetContent)
  if (hasTrigger) {
    return <Drawer isOpen={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} {...props}>{children}</Drawer>
  }
  return <StandaloneSheetCtx.Provider value={{ open, defaultOpen, onOpenChange }}>{children}</StandaloneSheetCtx.Provider>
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
  const standalone = useContext(StandaloneSheetCtx)
  const controlledOpen = overlayState ? overlayState.isOpen : standalone?.open
  const { mounted, finishExit } = useControlledOverlayMount(controlledOpen)
  const lateral = side === 'left' || side === 'right'
  if (!mounted) return null
  return <Drawer.Backdrop {...(standalone && !overlayState ? { isOpen: standalone.open, defaultOpen: standalone.defaultOpen, onOpenChange: standalone.onOpenChange } : {})}
    {...overlayState} onAnimationEnd={finishExit} onTransitionEnd={finishExit}
    shouldCloseOnInteractOutside={interactOutsideGuard(onInteractOutside)} className={overlayClassName}>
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
