'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SyntheticEvent } from 'react'

export interface OverlayEvents {
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  onInteractOutside?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
}

export function interactOutsideGuard(onInteractOutside?: (event: Event) => void) {
  if (!onInteractOutside) return undefined
  return () => {
    const event = new Event('interactoutside', { cancelable: true })
    onInteractOutside(event)
    return !event.defaultPrevented
  }
}

export function useOverlayLifecycle({ onOpenAutoFocus, onCloseAutoFocus }: OverlayEvents) {
  const close = useRef(onCloseAutoFocus)
  close.current = onCloseAutoFocus
  useLayoutEffect(() => {
    onOpenAutoFocus?.(new Event('openAutoFocus', { cancelable: true }))
    return () => { close.current?.(new Event('closeAutoFocus', { cancelable: true })) }
  }, [])
}

export function useControlledOverlayMount(isOpen: boolean | undefined, exitMs = 220) {
  const [prevOpen, setPrevOpen] = useState(isOpen)
  const [exiting, setExiting] = useState(false)

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen)
    if (isOpen === true) setExiting(false)
    else if (isOpen === false && prevOpen === true) setExiting(true)
  }

  useEffect(() => {
    if (!exiting) return
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setExiting(false), reduced ? 16 : exitMs)
    return () => window.clearTimeout(timer)
  }, [exiting, exitMs])

  const finishExit = useCallback((event: SyntheticEvent) => {
    if (isOpen !== false || event.target !== event.currentTarget) return
    setExiting(false)
  }, [isOpen])

  const mounted = isOpen === undefined || isOpen || exiting
  return { mounted, finishExit }
}
