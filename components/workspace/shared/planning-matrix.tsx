'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import styles from './planning-matrix.module.scss'

interface MatrixProps {
  selection?: string
  detail?: ReactNode
  children: (inline: ReactNode) => ReactNode
}

export function PlanningMatrix({ selection, detail, children }: MatrixProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)

  useLayoutEffect(() => {
    const grid = ref.current!
    const root = grid.parentElement?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    const table = grid.querySelector('table')!
    const hint = () => {
      grid.toggleAttribute('data-overflow', grid.scrollHeight > grid.clientHeight + 2)
      const more = grid.scrollHeight > grid.clientHeight + grid.scrollTop + 2
      grid.toggleAttribute('data-more-rows', more)
    }
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      setNarrow(grid.parentElement!.clientWidth <= 34 * rem)
      // Use the unscrolled origin, so scrolling itself never changes the height.
      const top = grid.getBoundingClientRect().top + (root?.scrollTop ?? window.scrollY)
      const bottom = root?.getBoundingClientRect().bottom ?? window.innerHeight
      const space = Math.floor(bottom - top - 42)
      grid.style.setProperty('--matrix-room', space + 'px')
      hint()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(table)
    observer.observe(grid)
    if (root) observer.observe(root)
    window.addEventListener('resize', measure)
    grid.addEventListener('scroll', hint, { passive: true })
    return () => {
      window.removeEventListener('resize', measure)
      grid.removeEventListener('scroll', hint)
      observer.disconnect()
    }
  }, [])

  useLayoutEffect(() => {
    if (!selection || !ref.current) return
    const trigger = ref.current.querySelector<HTMLElement>('button[aria-expanded="true"]')
    if (!trigger) return
    const bounds = trigger.getBoundingClientRect()
    if (narrow && bounds.bottom > window.innerHeight - 230) trigger.scrollIntoView({ block: 'start' })
    else if (!narrow) trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selection, narrow])

  return (
    <>
      <div className={styles.frame}>
        <ScrollArea
          bothAxes
          scrollbarSize="thin"
          className={styles.scrollWrap}
          viewportProps={{ ref, size: 0, className: styles.window, 'data-detail': !!detail } as Record<string, unknown>}
        >
          {children(narrow && detail ? <div className={styles.inline}>{detail}</div> : null)}
        </ScrollArea>
        <span className={styles.more} aria-hidden="true">{t('下滑查看更多')}</span>
      </div>
      {!narrow && detail}
    </>
  )
}
