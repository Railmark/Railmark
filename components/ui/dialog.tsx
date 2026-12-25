'use client'
import { t } from '@/lib/i18n'
import { Description } from '@heroui/react/description'
import { Modal } from '@heroui/react/modal'
import { X } from 'lucide-react'
import { Children, createContext, isValidElement, useContext } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { interactOutsideGuard, useControlledOverlayMount, useOverlayLifecycle } from './overlay-lifecycle'
import type { OverlayEvents } from './overlay-lifecycle'
import { renderScrollViewport } from './scroll-area'

const StandaloneDialogCtx = createContext<{ open?: boolean, defaultOpen?: boolean, onOpenChange?: (isOpen: boolean) => void } | null>(null)

export function Dialog({ open, defaultOpen, onOpenChange, children, ...props }: Omit<ComponentProps<typeof Modal>, 'isOpen'> & {
  open?: boolean, defaultOpen?: boolean,
}) {
  const hasTrigger = Children.toArray(children).some(c => isValidElement(c) && c.type === DialogTrigger)
  if (hasTrigger) {
    return <Modal isOpen={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} {...props}>{children}</Modal>
  }
  return <StandaloneDialogCtx.Provider value={{ open, defaultOpen, onOpenChange }}>{children}</StandaloneDialogCtx.Provider>
}
export function DialogTrigger({ children }: { children: ReactNode, asChild?: boolean }) { return children }
export function DialogContent({ children, className, showCloseButton = true, onOpenAutoFocus, onCloseAutoFocus,
  onInteractOutside, onEscapeKeyDown, size, scroll, ...props }: Omit<ComponentProps<'div'>, 'role'> & OverlayEvents & {
    role?: 'dialog' | 'alertdialog', showCloseButton?: boolean,
  } & Pick<ComponentProps<typeof Modal.Container>, 'size' | 'scroll'>) {
  const standalone = useContext(StandaloneDialogCtx)
  const { mounted, finishExit } = useControlledOverlayMount(standalone?.open)
  if (!mounted) return null
  return <Modal.Backdrop shouldCloseOnInteractOutside={interactOutsideGuard(onInteractOutside)}
    onAnimationEnd={finishExit} onTransitionEnd={finishExit}
    {...(standalone ? { isOpen: standalone.open, defaultOpen: standalone.defaultOpen, onOpenChange: standalone.onOpenChange } : {})}>
    <Modal.Container size={size} scroll={scroll}>
      <DialogSurface className={className} onOpenAutoFocus={onOpenAutoFocus} onCloseAutoFocus={onCloseAutoFocus} {...props}>
        <div className="contents" onKeyDownCapture={event => {
          if (event.key === 'Escape') onEscapeKeyDown?.(event.nativeEvent)
        }}>
          {children}
        </div>
        {showCloseButton && <Modal.CloseTrigger aria-label={t('关闭')}><X aria-hidden="true" /></Modal.CloseTrigger>}
      </DialogSurface>
    </Modal.Container>
  </Modal.Backdrop>
}
function DialogSurface({ onOpenAutoFocus, onCloseAutoFocus, ...props }: ComponentProps<typeof Modal.Dialog> & OverlayEvents) {
  useOverlayLifecycle({ onOpenAutoFocus, onCloseAutoFocus })
  return <Modal.Dialog {...props} />
}
export const DialogHeader = Modal.Header
export function DialogBody(props: ComponentProps<'div'>) {
  return <Modal.Body render={renderScrollViewport} {...props} />
}
export const DialogFooter = Modal.Footer
export const DialogTitle = Modal.Heading
export const DialogDescription = Description
