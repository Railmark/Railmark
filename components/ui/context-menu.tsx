'use client'

import { renderScrollViewport } from './scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Separator } from '@heroui/react/separator'
import { mergeProps } from '@react-aria/utils'
import { Children, cloneElement, createContext, isValidElement, useContext, useEffect, useId, useRef, useState } from 'react'
import type { ComponentProps, ReactElement, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useOverlayLifecycle } from './overlay-lifecycle'
import type { OverlayEvents } from './overlay-lifecycle'

interface ContextState {
  open: boolean
  setOpen: (value: boolean) => void
  opener: RefObject<HTMLElement | null>
  anchor: RefObject<HTMLDivElement | null>
  show: (x: number, y: number) => void
}
const Context = createContext<ContextState | null>(null)
function useMenu() {
  const menu = useContext(Context)
  if (!menu) throw new Error('Context menu must have a root')
  return menu
}
export function ContextMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [point, setPoint] = useState({ x: 0, y: 0 })
  const [mounted, setMounted] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLElement>(null)
  useEffect(() => { setMounted(true) }, [])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])
  return <Context value={{ open, setOpen, anchor, opener, show: (x, y) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setPoint({ x, y }); setOpen(true)
  } }}>
    {mounted && createPortal(
      <div ref={anchor} aria-hidden="true" className="pointer-events-none fixed z-50 size-px" style={{ left: point.x, top: point.y }} />,
      document.body,
    )}
    {children}
  </Context>
}
export function ContextMenuTrigger({ children, asChild, disabled, onKeyDown, onContextMenu, ...props }:
  ComponentProps<'div'> & { asChild?: boolean, disabled?: boolean }) {
  const menu = useMenu()
  const handlers: ComponentProps<'div'> = {
    ...props,
    'aria-haspopup': 'menu',
    'aria-expanded': menu.open,
    'aria-keyshortcuts': disabled ? undefined : 'Shift+F10',
    onContextMenu: event => {
      onContextMenu?.(event)
      if (disabled || event.defaultPrevented) return
      event.preventDefault()
      event.currentTarget.focus({ preventScroll: true })
      menu.show(event.clientX, event.clientY)
    },
    onKeyDown: event => {
      onKeyDown?.(event)
      if (disabled || event.defaultPrevented || event.nativeEvent.isComposing) return
      if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
      event.preventDefault()
      const rect = event.currentTarget.getBoundingClientRect()
      menu.show(rect.left + 16, rect.bottom)
    },
  }
  const child = asChild ? Children.only(children) : null
  if (isValidElement(child)) {
    return cloneElement(child as ReactElement<ComponentProps<'div'>>, mergeProps(child.props as ComponentProps<'div'>, handlers))
  }
  return <div {...handlers}>{children}</div>
}
export function ContextMenuContent({ children, onCloseAutoFocus, className, ...props }: ComponentProps<'div'> & OverlayEvents) {
  const { anchor, open, setOpen, opener } = useMenu()
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  if (!mounted) return null
  return createPortal(
    <Dropdown isOpen={open} onOpenChange={setOpen}>
      <Dropdown.Trigger aria-hidden="true" excludeFromTabOrder className="sr-only">{t('操作')}</Dropdown.Trigger>
      <Dropdown.Popover triggerRef={anchor} placement="bottom start">
        <MenuLifecycle onCloseAutoFocus={event => {
          onCloseAutoFocus?.(event)
          if (!event.defaultPrevented && opener.current?.isConnected) opener.current.focus({ preventScroll: true })
        }}>
          <Dropdown.Menu render={renderScrollViewport} className={className} aria-label={props['aria-label'] ?? t('操作')}>{children}</Dropdown.Menu>
        </MenuLifecycle>
      </Dropdown.Popover>
    </Dropdown>,
    document.body,
  )
}
function MenuLifecycle({ children, onCloseAutoFocus }: { children: ReactNode } & OverlayEvents) {
  useOverlayLifecycle({ onCloseAutoFocus })
  return children
}
export function ContextMenuItem({ onSelect, disabled, variant, className, children, ...props }: Omit<ComponentProps<typeof Dropdown.Item>, 'onSelect' | 'variant'> & {
  onSelect?: (event: Event) => void, disabled?: boolean, variant?: 'default' | 'destructive',
}) {
  const id = useId()
  const danger = variant === 'destructive'
  return <Dropdown.Item id={id} isDisabled={disabled} variant={danger ? 'danger' : undefined}
    className={cn(danger && 'text-danger', className)}
    onAction={() => onSelect?.(new Event('select', { cancelable: true }))} {...props}>
    {typeof children === 'function' ? children : <span data-slot="label" className="contents">{children}</span>}
  </Dropdown.Item>
}
export const ContextMenuSeparator = Separator
