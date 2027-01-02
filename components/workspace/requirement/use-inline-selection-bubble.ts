'use client'

import type { Editor } from '@tiptap/core'
import { useCallback, useEffect, useRef, useState } from 'react'

export interface SelectionBubblePos {
  left: number
  top: number
  flipped: boolean
}

const DEFAULT_WIDTH = 284
const DEFAULT_HEIGHT = 36
const EDGE_MARGIN = 8

export function useInlineSelectionBubble(editor: Editor | null) {
  const [pos, setPos] = useState<SelectionBubblePos | null>(null)
  const bubbleRef = useRef<HTMLDivElement | null>(null)

  const clear = useCallback(() => setPos(null), [])

  const update = useCallback(() => {
    if (!editor || editor.isDestroyed) {
      setPos(null)
      return
    }
    const { selection } = editor.state
    if (selection.empty) {
      setPos(null)
      return
    }
    const domSelection = window.getSelection()
    if (!domSelection?.rangeCount || domSelection.isCollapsed || !domSelection.toString().trim()) {
      setPos(null)
      return
    }
    const range = domSelection.getRangeAt(0)
    const root = editor.view.dom
    if (!root.contains(range.commonAncestorContainer)) {
      setPos(null)
      return
    }
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect()
    if (!rect || (!rect.width && !rect.height)) {
      setPos(null)
      return
    }
    const viewport = root.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
    if (viewport && (rect.bottom < viewport.top || rect.top > viewport.bottom)) {
      setPos(null)
      return
    }
    const width = bubbleRef.current?.offsetWidth || DEFAULT_WIDTH
    const height = bubbleRef.current?.offsetHeight || DEFAULT_HEIGHT
    const center = rect.left + rect.width / 2
    const minLeft = Math.max(EDGE_MARGIN, (viewport?.left ?? 0) + EDGE_MARGIN)
    const maxRight = Math.min(window.innerWidth, viewport?.right ?? window.innerWidth)
    const maxLeft = Math.max(minLeft, maxRight - width - EDGE_MARGIN)
    const left = Math.max(minLeft, Math.min(center - width / 2, maxLeft))
    const flipped = rect.top - height - 8 < EDGE_MARGIN
    const top = flipped ? rect.bottom + 6 : rect.top - height - 8
    setPos((prev) =>
      prev && Math.abs(prev.left - left) < 0.5 && Math.abs(prev.top - top) < 0.5 && prev.flipped === flipped
        ? prev
        : { left, top, flipped },
    )
  }, [editor])

  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    const onBlur = ({ event }: { event: FocusEvent }) => {
      const next = event.relatedTarget as Element | null
      if (next?.closest('[data-inline-doc-chrome]')) return
      cancelAnimationFrame(frame)
      setPos(null)
    }
    document.addEventListener('selectionchange', schedule)
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    editor.on('selectionUpdate', schedule)
    editor.on('blur', onBlur)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', schedule)
      window.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      editor.off('selectionUpdate', schedule)
      editor.off('blur', onBlur)
    }
  }, [editor, update])

  return { pos, bubbleRef, clear }
}
