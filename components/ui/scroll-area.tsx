'use client'
import { ScrollShadow } from '@heroui/react/scroll-shadow'
import {
  useCallback, useEffect, useRef,
  type ComponentProps, type ReactNode, type UIEvent,
} from 'react'
import { cn } from '@/lib/utils'
import { assignRef, attachThumbDrag, syncAxisThumb, type ScrollAxis, type ScrollDragState } from './scroll-area-utils'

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

  return (
    <ScrollShadow
      data-slot="scroll-area-viewport"
      data-scroll-viewport=""
      size={size}
      onScroll={handleScroll}
      {...props}
    />
  )
}

// Use the collection's own element so React Aria keeps its focus and scroll ref.
export function renderScrollViewport(props: ComponentProps<'div'>) {
  return <ScrollViewport {...props} />
}

export type ScrollAreaViewportProps = Omit<ComponentProps<typeof ScrollShadow>, 'children' | 'orientation'> & {
  'data-slot'?: string
  'data-sidebar'?: string
}

export function ScrollArea({
  children, className, viewportProps, renderViewport, horizontal = false, bothAxes = false,
  type = 'hover', scrollbarSize = 'thin', scrollHideDelay = 650, onPointerEnter, ...props
}: ComponentProps<'div'> & {
  viewportProps?: ScrollAreaViewportProps,
  renderViewport?: (props: ComponentProps<typeof ScrollViewport>) => ReactNode,
  horizontal?: boolean,
  bothAxes?: boolean,
  type?: 'hover' | 'auto' | 'always' | 'scroll',
  scrollHideDelay?: number,
  scrollbarSize?: 'default' | 'thin',
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const vTrackRef = useRef<HTMLDivElement>(null)
  const vThumbRef = useRef<HTMLDivElement>(null)
  const hTrackRef = useRef<HTMLDivElement>(null)
  const hThumbRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number | null>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragRef = useRef<ScrollDragState | null>(null)

  const externalRef = viewportProps?.ref
  const externalOnScroll = viewportProps?.onScroll
  const showVertical = bothAxes || !horizontal
  const showHorizontal = bothAxes || horizontal
  const orientation: ScrollAxis = horizontal && !bothAxes ? 'horizontal' : 'vertical'
  const showAlways = type === 'always'

  const setViewportNode = useCallback((node: HTMLDivElement | null) => {
    viewportRef.current = node
    assignRef(externalRef, node)
  }, [externalRef])

  const syncThumbs = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const vOverflows = showVertical ? syncAxisThumb(viewport, vTrackRef.current, vThumbRef.current, 'vertical') : false
    const hOverflows = showHorizontal ? syncAxisThumb(viewport, hTrackRef.current, hThumbRef.current, 'horizontal') : false
    if (!vOverflows && !hOverflows && rootRef.current) delete rootRef.current.dataset.scrolling
  }, [showVertical, showHorizontal])

  const scheduleSync = useCallback(() => {
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      syncThumbs()
    })
  }, [syncThumbs])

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

    syncThumbs()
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
  }, [scheduleSync, syncThumbs])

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

  const scrollProps = {
    size: 40,
    trackScrolling: false,
    ...viewportProps,
    ref: setViewportNode,
    onScroll: handleViewportScroll,
    orientation,
    className: cn('size-full overscroll-none', viewportProps?.className),
    'data-scroll-viewport': '',
    'data-scrollbar-visibility': showAlways ? 'always' : undefined,
    children,
  } as const

  return (
    <div
      ref={rootRef}
      data-slot="scroll-area"
      data-scrollbar={scrollbarSize}
      data-scrollbar-type={type}
      data-scrollbar-visibility={showAlways ? 'always' : undefined}
      className={cn('relative min-h-0 min-w-0', className)}
      onPointerEnter={event => { onPointerEnter?.(event); scheduleSync() }}
      {...props}
    >
      {renderViewport ? renderViewport(scrollProps) : <ScrollViewport {...scrollProps} />}
      {showVertical && (
        <div
          ref={vTrackRef}
          aria-hidden="true"
          data-slot="scroll-area-scrollbar"
          data-orientation="vertical"
          data-overflow="false"
        >
          <div
            ref={vThumbRef}
            data-slot="scroll-area-thumb"
            onPointerDown={e => attachThumbDrag(e, viewportRef.current, vTrackRef.current, vThumbRef.current, rootRef.current, 'vertical', dragRef)}
          />
        </div>
      )}
      {showHorizontal && (
        <div
          ref={hTrackRef}
          aria-hidden="true"
          data-slot="scroll-area-scrollbar"
          data-orientation="horizontal"
          data-overflow="false"
        >
          <div
            ref={hThumbRef}
            data-slot="scroll-area-thumb"
            onPointerDown={e => attachThumbDrag(e, viewportRef.current, hTrackRef.current, hThumbRef.current, rootRef.current, 'horizontal', dragRef)}
          />
        </div>
      )}
    </div>
  )
}
