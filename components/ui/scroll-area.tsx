'use client'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import {
  useCallback, useEffect, useRef,
  type ComponentProps, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref, type UIEvent,
} from 'react'
import { cn } from '@/lib/utils'

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) (ref as { current: T | null }).current = value
}

export function ScrollViewport({ size = 8, scrollHideDelay = 650, trackScrolling = true, onScroll, ...props }:
  ComponentProps<typeof ScrollShadow> & { scrollHideDelay?: number, trackScrolling?: boolean }) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hostRef = useRef<HTMLElement | null>(null)

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (hostRef.current) delete hostRef.current.dataset.scrolling
  }, [])

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    onScroll?.(event)
    if (!trackScrolling) return
    const el = event.currentTarget
    hostRef.current = el
    el.dataset.scrolling = 'true'
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      delete el.dataset.scrolling
      timerRef.current = null
    }, scrollHideDelay)
  }

  return <ScrollShadow data-slot="scroll-area-viewport" size={size} onScroll={handleScroll} {...props} />
}

// Use the collection's own element so React Aria keeps its focus and scroll ref.
export function renderScrollViewport(props: ComponentProps<'div'>) {
  return <ScrollViewport {...props} />
}

interface DragState {
  pointerId: number
  startCoord: number
  startScroll: number
  ratio: number
  cleanup: () => void
}

export function ScrollArea({
  children, className, viewportProps, renderViewport, horizontal = false, type = 'hover',
  scrollbarSize, scrollHideDelay = 650, onPointerEnter, ...props
}: ComponentProps<'div'> & {
  viewportProps?: Omit<ComponentProps<typeof ScrollShadow>, 'children' | 'orientation'>,
  renderViewport?: (props: ComponentProps<typeof ScrollViewport>) => ReactNode,
  horizontal?: boolean, type?: 'hover' | 'auto' | 'always' | 'scroll',
  scrollHideDelay?: number, scrollbarSize?: 'default' | 'thin',
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number | null>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragRef = useRef<DragState | null>(null)

  const externalRef = viewportProps?.ref
  const externalOnScroll = viewportProps?.onScroll
  const orientation = horizontal ? 'horizontal' : 'vertical'
  const showAlways = type === 'always' || type === 'auto'

  const setViewportNode = useCallback((node: HTMLDivElement | null) => {
    viewportRef.current = node
    assignRef(externalRef, node)
  }, [externalRef])

  const syncThumb = useCallback(() => {
    const viewport = viewportRef.current
    const track = trackRef.current
    const thumb = thumbRef.current
    if (!viewport || !track || !thumb) return

    const style = getComputedStyle(viewport)
    const overflowRule = horizontal ? style.overflowX : style.overflowY
    const scrollSize = horizontal ? viewport.scrollWidth : viewport.scrollHeight
    const clientSize = horizontal ? viewport.clientWidth : viewport.clientHeight
    const scrollPos = horizontal ? viewport.scrollLeft : viewport.scrollTop
    const maxScroll = scrollSize - clientSize
    const overflows = overflowRule !== 'hidden' && overflowRule !== 'clip' && clientSize > 0 && maxScroll > 1

    if (!overflows) {
      track.dataset.overflow = 'false'
      if (rootRef.current) delete rootRef.current.dataset.scrolling
      return
    }

    track.dataset.overflow = 'true'
    const trackSize = (horizontal ? track.clientWidth : track.clientHeight) || Math.max(0, clientSize - 8)
    const thumbSize = Math.min(trackSize, Math.max(24, Math.round((clientSize / scrollSize) * trackSize)))
    const maxOffset = Math.max(0, trackSize - thumbSize)
    const ratio = Math.min(1, Math.max(0, scrollPos / maxScroll))
    const offset = ratio * maxOffset

    if (horizontal) {
      thumb.style.width = `${thumbSize}px`
      thumb.style.height = ''
      thumb.style.transform = `translate3d(${offset}px, 0, 0)`
    } else {
      thumb.style.height = `${thumbSize}px`
      thumb.style.width = ''
      thumb.style.transform = `translate3d(0, ${offset}px, 0)`
    }
  }, [horizontal])

  const scheduleSync = useCallback(() => {
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      syncThumb()
    })
  }, [syncThumb])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return

    const observedChildren = new Set<Element>()
    const ro = new ResizeObserver(scheduleSync)
    ro.observe(viewport)

    const observeDirectChildren = () => {
      const current = new Set(Array.from(viewport.children))
      for (const el of observedChildren) {
        if (!current.has(el)) { ro.unobserve(el); observedChildren.delete(el) }
      }
      for (const el of current) {
        if (!observedChildren.has(el)) { ro.observe(el); observedChildren.add(el) }
      }
    }
    observeDirectChildren()

    const mo = new MutationObserver(records => {
      if (records.some(r => r.type === 'childList' && r.target === viewport)) observeDirectChildren()
      scheduleSync()
    })
    mo.observe(viewport, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['hidden', 'open', 'style', 'class', 'data-open', 'data-state'],
    })

    syncThumb()
    let alive = true
    document.fonts?.ready.then(() => { if (alive) scheduleSync() })

    return () => {
      alive = false
      ro.disconnect()
      mo.disconnect()
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null }
      if (hideTimerRef.current) { clearTimeout(hideTimerRef.current); hideTimerRef.current = null }
      dragRef.current?.cleanup()
      if (rootRef.current) {
        delete rootRef.current.dataset.scrolling
        delete rootRef.current.dataset.dragging
      }
    }
  }, [scheduleSync, syncThumb])

  function handleViewportScroll(event: UIEvent<HTMLDivElement>) {
    externalOnScroll?.(event)
    scheduleSync()
    const root = rootRef.current
    if (!root) return
    root.dataset.scrolling = 'true'
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    hideTimerRef.current = setTimeout(() => {
      delete root.dataset.scrolling
      hideTimerRef.current = null
    }, scrollHideDelay)
  }

  function handleThumbPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const viewport = viewportRef.current
    const track = trackRef.current
    const thumb = thumbRef.current
    const root = rootRef.current
    if (!viewport || !track || !thumb || !root) return

    const scrollSize = horizontal ? viewport.scrollWidth : viewport.scrollHeight
    const clientSize = horizontal ? viewport.clientWidth : viewport.clientHeight
    const maxScroll = scrollSize - clientSize
    const trackSize = horizontal ? track.clientWidth : track.clientHeight
    const thumbSize = horizontal ? thumb.offsetWidth : thumb.offsetHeight
    const maxOffset = trackSize - thumbSize
    if (maxScroll <= 1 || maxOffset <= 0) return

    event.preventDefault()
    event.stopPropagation()
    dragRef.current?.cleanup()
    root.dataset.dragging = 'true'
    thumb.dataset.active = 'true'

    const pointerId = event.pointerId
    const startCoord = horizontal ? event.clientX : event.clientY
    const startScroll = horizontal ? viewport.scrollLeft : viewport.scrollTop
    const ratio = maxScroll / maxOffset

    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      const coord = horizontal ? moveEvent.clientX : moveEvent.clientY
      const next = startScroll + (coord - startCoord) * ratio
      if (horizontal) viewport.scrollLeft = next
      else viewport.scrollTop = next
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      dragRef.current = null
      delete thumb.dataset.active
      delete root.dataset.dragging
    }
    const onEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return
      cleanup()
    }

    dragRef.current = { pointerId, startCoord, startScroll, ratio, cleanup }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  const scrollProps = {
    size: 40,
    trackScrolling: false,
    ...viewportProps,
    ref: setViewportNode,
    onScroll: handleViewportScroll,
    orientation,
    className: cn('size-full overscroll-none', viewportProps?.className),
    'data-scrollbar-visibility': showAlways ? 'always' : undefined,
    children,
  } as const

  return (
    <div
      ref={rootRef}
      data-slot="scroll-area"
      data-scrollbar={scrollbarSize ?? (showAlways ? undefined : 'thin')}
      data-scrollbar-type={type}
      data-scrollbar-visibility={showAlways ? 'always' : undefined}
      className={cn('relative min-h-0 min-w-0', className)}
      onPointerEnter={event => { onPointerEnter?.(event); scheduleSync() }}
      {...props}
    >
      {renderViewport ? renderViewport(scrollProps) : <ScrollViewport {...scrollProps} />}
      <div
        ref={trackRef}
        aria-hidden="true"
        data-slot="scroll-area-scrollbar"
        data-orientation={orientation}
        data-overflow="false"
      >
        <div
          ref={thumbRef}
          data-slot="scroll-area-thumb"
          onPointerDown={handleThumbPointerDown}
        />
      </div>
    </div>
  )
}
