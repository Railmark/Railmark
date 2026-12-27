import { useLayoutEffect, useRef, useState } from 'react'
import { useSession } from './context'

export function useChatScroll() {
  const { session, readingPositions } = useSession()
  const viewport = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const [away, setAway] = useState(false)

  function onScroll() {
    const el = viewport.current
    if (!el?.clientHeight) return
    follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 8
    setAway(!follow.current)
  }

  function bottom() {
    const el = viewport.current
    if (el) el.scrollTop = el.scrollHeight
    onScroll()
  }

  useLayoutEffect(() => {
    const el = viewport.current
    const dock = footer.current
    if (!el || !dock) return
    // Keep the scrollbar full height. Reserve only the actual overlay height.
    function measure() {
      if (!el?.clientHeight || !dock) return
      el.style.setProperty('--dock', dock.offsetHeight + 'px')
      if (follow.current) el.scrollTop = el.scrollHeight
    }
    measure()
    const saved = readingPositions.get(session.id)
    if (saved != null) el.scrollTop = saved
    onScroll()
    const resize = new ResizeObserver(measure)
    resize.observe(dock)
    resize.observe(el)
    if (el.firstElementChild) resize.observe(el.firstElementChild)
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || !e.deltaY || !el || !(e.target instanceof Element)) return
      const field = e.target.closest('textarea,[data-scroll-viewport]')
      if (field && (e.deltaY < 0 ? field.scrollTop > 0 : field.scrollTop + field.clientHeight < field.scrollHeight - 1)) return
      e.preventDefault()
      el.scrollTop += e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? el.clientHeight : 1)
    }
    dock.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      dock.removeEventListener('wheel', wheel)
      if (follow.current) readingPositions.delete(session.id)
      else readingPositions.set(session.id, el.scrollTop)
    }
  }, [session.id, readingPositions])

  return { viewport, footer, follow, away, bottom, onScroll }
}
