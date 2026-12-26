import type { PointerEvent as ReactPointerEvent, Ref } from 'react'

export type ScrollAxis = 'vertical' | 'horizontal'

export interface ScrollDragState {
  pointerId: number
  axis: ScrollAxis
  cleanup: () => void
}

export function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === 'function') ref(value)
  else if (ref) (ref as { current: T | null }).current = value
}

export function syncAxisThumb(
  viewport: HTMLElement | null,
  track: HTMLElement | null,
  thumb: HTMLElement | null,
  axis: ScrollAxis,
): boolean {
  if (!viewport || !track || !thumb) return false
  const isHorizontal = axis === 'horizontal'
  const style = getComputedStyle(viewport)
  const overflowRule = isHorizontal ? style.overflowX : style.overflowY
  const scrollSize = isHorizontal ? viewport.scrollWidth : viewport.scrollHeight
  const clientSize = isHorizontal ? viewport.clientWidth : viewport.clientHeight
  const scrollPos = isHorizontal ? viewport.scrollLeft : viewport.scrollTop
  const maxScroll = scrollSize - clientSize
  const overflows = overflowRule !== 'hidden' && overflowRule !== 'clip' && clientSize > 0 && maxScroll > 1

  if (!overflows) {
    track.dataset.overflow = 'false'
    return false
  }

  track.dataset.overflow = 'true'
  const trackSize = (isHorizontal ? track.clientWidth : track.clientHeight) || Math.max(0, clientSize - 8)
  const thumbSize = Math.min(trackSize, Math.max(20, Math.round((clientSize / scrollSize) * trackSize)))
  const maxOffset = Math.max(0, trackSize - thumbSize)
  const ratio = Math.min(1, Math.max(0, scrollPos / maxScroll))
  const offset = ratio * maxOffset

  if (isHorizontal) {
    thumb.style.width = `${thumbSize}px`
    thumb.style.height = ''
    thumb.style.transform = `translate3d(${offset}px, 0, 0)`
  } else {
    thumb.style.height = `${thumbSize}px`
    thumb.style.width = ''
    thumb.style.transform = `translate3d(0, ${offset}px, 0)`
  }
  return true
}

export function attachThumbDrag(
  event: ReactPointerEvent<HTMLDivElement>,
  viewport: HTMLElement | null,
  track: HTMLElement | null,
  thumb: HTMLElement | null,
  root: HTMLElement | null,
  axis: ScrollAxis,
  dragRef: { current: ScrollDragState | null },
) {
  if (event.button !== 0 || !viewport || !track || !thumb || !root) return
  const isHorizontal = axis === 'horizontal'
  const scrollSize = isHorizontal ? viewport.scrollWidth : viewport.scrollHeight
  const clientSize = isHorizontal ? viewport.clientWidth : viewport.clientHeight
  const maxScroll = scrollSize - clientSize
  const trackSize = isHorizontal ? track.clientWidth : track.clientHeight
  const thumbSize = isHorizontal ? thumb.offsetWidth : thumb.offsetHeight
  const maxOffset = trackSize - thumbSize
  if (maxScroll <= 1 || maxOffset <= 0) return

  event.preventDefault()
  event.stopPropagation()
  dragRef.current?.cleanup()
  root.dataset.dragging = 'true'
  thumb.dataset.active = 'true'

  const pointerId = event.pointerId
  const startCoord = isHorizontal ? event.clientX : event.clientY
  const startScroll = isHorizontal ? viewport.scrollLeft : viewport.scrollTop
  const ratio = maxScroll / maxOffset

  const onMove = (moveEvent: PointerEvent) => {
    if (moveEvent.pointerId !== pointerId) return
    const coord = isHorizontal ? moveEvent.clientX : moveEvent.clientY
    const next = startScroll + (coord - startCoord) * ratio
    if (isHorizontal) viewport.scrollLeft = next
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

  dragRef.current = { pointerId, axis, cleanup }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
}
