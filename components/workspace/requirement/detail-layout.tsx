'use client'

import { t } from '../../../lib/i18n'
import { generation } from '../../../lib/cloud/scope'
import { FollowCitation } from '../discussion/sources'
import { PanelLeft, PanelRight } from 'lucide-react'
import { Button } from '../../ui/button'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Requirement } from '../../../lib/mygo'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../../ui/sheet'
import { DetailNavigation, RequirementQueue, type useDetailQueue } from './requirement-queue'
import styles from './requirement-detail.module.scss'

type CloseSheet = (after?: () => void) => void

function DetailSheet({ side, title, children }: {
  side: 'left' | 'right'
  title: string
  children: (close: CloseSheet) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const pending = useRef<(() => void) | undefined>(undefined)
  const close: CloseSheet = after => {
    const token = generation()
    pending.current = after && (() => { if (token === generation()) after() })
    setOpen(false)
  }
  const Icon = side === 'left' ? PanelLeft : PanelRight
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('打开') + title}><Icon /></Button>
      <SheetContent onCloseAutoFocus={() => {
        const action = pending.current
        pending.current = undefined
        if (action) requestAnimationFrame(action)
      }} side={side} className="flex min-h-0 w-[min(23rem,95vw)] flex-col">
        <SheetHeader><SheetTitle>{title}</SheetTitle></SheetHeader>
        <div className="min-h-0 overflow-y-auto px-4 pb-5"><FollowCitation value={close}>{children(close)}</FollowCitation></div>
      </SheetContent>
    </Sheet>
  )
}

export function DetailLayout({ queue, onOpen, aside, children }: {
  queue: ReturnType<typeof useDetailQueue>
  onOpen: (item: Requirement) => void
  aside: (close: CloseSheet) => ReactNode
  children: (navigation: ReactNode) => ReactNode
}) {
  const container = useRef<HTMLElement>(null)
  const [columns, setColumns] = useState(1)
  useLayoutEffect(() => {
    const node = container.current!
    const viewport = node.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    function measure() {
      const width = node.clientWidth
      const count = width >= 968 ? 3 : width >= 740 ? 2 : 1
      setColumns(count)
      if (viewport) node.style.setProperty('--detail-height', viewport.clientHeight + 'px')
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    if (viewport) observer.observe(viewport)
    measure()
    return () => observer.disconnect()
  }, [])
  const pinned = columns === 3 && queue.available
  const list = (close?: CloseSheet) => <RequirementQueue queue={queue}
    onOpen={item => close ? close(() => onOpen(item)) : onOpen(item)} />
  const navigation = <DetailNavigation queue={queue} onOpen={onOpen}
    showQueue={!pinned && queue.available && <DetailSheet side="left" title={t('需求队列')}>{list}</DetailSheet>}
    showProperties={columns === 1 && <DetailSheet side="right" title={t('属性和交接记录')}>{aside}</DetailSheet>} />

  return (
    <article ref={container} className={styles.layout} data-queue={pinned} data-properties={columns > 1}>
      {pinned && <div className={styles.queueRail}>{list()}</div>}
      <div className={styles.detail}>{children(navigation)}</div>
      {columns > 1 && <aside className={styles.aside}>{aside(() => {})}</aside>}
    </article>
  )
}
