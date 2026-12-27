import { useLayoutEffect, useRef, type RefObject } from 'react'

// React Activity disconnects layout effects while the detail page is open.
// Restore each scrollport independently, including after the document editor mounts.
export function useReturnScroll(ref: RefObject<HTMLDivElement | null>) {
  const saved = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const top = saved.current
    let frame = 0
    if (top !== undefined) {
      let retries = 0
      const restore = () => {
        element.scrollTop = top
        if (element.scrollTop < top - 1 && ++retries < 8) frame = requestAnimationFrame(restore)
      }
      frame = requestAnimationFrame(restore)
    }
    return () => {
      cancelAnimationFrame(frame)
      saved.current = element.scrollTop
    }
  }, [ref])
}
