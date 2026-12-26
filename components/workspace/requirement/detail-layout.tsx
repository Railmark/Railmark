'use client'

import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { generation } from '@/lib/cloud/scope'
import { FollowCitation } from '../discussion/sources'
import { PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRight, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Requirement } from '@/lib/mygo'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { DetailNavigation, RequirementQueue, type useDetailQueue } from './requirement-queue'
import styles from './requirement-detail.module.scss'

type CloseSheet = (after?: () => void) => void
type Side = 'left' | 'right'

const railsPreferenceKey = 'railmark.requirement-detail-rails.v1'

function DetailRailToggle({ side, id, expanded, onToggle }: {
  side: Side, id: string, expanded: boolean, onToggle: () => void
}) {
  const label = side === 'left'
    ? t(expanded ? '收起需求队列' : '展开需求队列')
    : t(expanded ? '收起属性和交接记录' : '展开属性和交接记录')
  const Icon = side === 'left'
    ? expanded ? PanelLeftClose : PanelLeftOpen
    : expanded ? PanelRightClose : PanelRightOpen
  return <Button type="button" variant="ghost" size="icon-sm" title={label} className={styles.railToggle}
    aria-expanded={expanded} aria-controls={id} onClick={onToggle}><Icon aria-hidden="true" /></Button>
}

function DetailSheet({ side, title, children }: {
  side: Side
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
        <ScrollArea scrollbarSize="thin" className="min-h-0 flex-1" viewportProps={{ size: 0, className: 'px-4 pb-5' }}>
          <FollowCitation value={close}>{children(close)}</FollowCitation>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}

export function DetailLayout({ queue, onOpen, aside, children }: {
  queue: ReturnType<typeof useDetailQueue>
  onOpen: (item: Requirement) => void
  aside: (close: CloseSheet) => ReactNode
  children: (navigation: ReactNode, rails: { queue: ReactNode, properties: ReactNode }) => ReactNode
}) {
  const container = useRef<HTMLElement>(null)
  const id = useId()
  const queueId = id + '-queue'
  const propertiesId = id + '-properties'
  const [columns, setColumns] = useState(1)
  const [collapsed, setCollapsed] = useState({ left: false, right: false })
  const [animate, setAnimate] = useState(false)
  useLayoutEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(railsPreferenceKey) ?? 'null')
      setCollapsed({ left: saved?.left === true, right: saved?.right === true })
    } catch { /* Use both rails if no preference is available. */ }
  }, [])
  useLayoutEffect(() => {
    const node = container.current!
    const viewport = node.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    function measure() {
      const width = node.clientWidth
      const count = width >= 968 ? 3 : width >= 740 ? 2 : 1
      setColumns(count)
      node.style.setProperty('--detail-width', width + 'px')
      if (viewport) node.style.setProperty('--detail-height', viewport.clientHeight + 'px')
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    if (viewport) observer.observe(viewport)
    measure()
    return () => observer.disconnect()
  }, [])
  const pinned = columns === 3 && queue.available
  const showProperties = columns > 1
  const queueExpanded = pinned && !collapsed.left
  const propertiesExpanded = showProperties && !collapsed.right
  useLayoutEffect(() => setAnimate(false), [columns, pinned])

  function toggle(side: Side) {
    const next = { ...collapsed, [side]: !collapsed[side] }
    setAnimate(true)
    setCollapsed(next)
    try { localStorage.setItem(railsPreferenceKey, JSON.stringify(next)) } catch { /* Keep this view usable without storage. */ }
  }

  const list = (close?: CloseSheet) => <RequirementQueue queue={queue}
    onOpen={item => close ? close(() => onOpen(item)) : onOpen(item)} />
  const rails = {
    queue: pinned ? <DetailRailToggle side="left" id={queueId} expanded={queueExpanded} onToggle={() => toggle('left')} /> :
      queue.available && <DetailSheet side="left" title={t('需求队列')}>{list}</DetailSheet>,
    properties: showProperties ?
      <DetailRailToggle side="right" id={propertiesId} expanded={propertiesExpanded} onToggle={() => toggle('right')} /> :
      <DetailSheet side="right" title={t('属性和交接记录')}>{aside}</DetailSheet>,
  }

  return (
    <article ref={container} className={styles.layout} data-queue={pinned} data-motion={animate || undefined}
      data-queue-expanded={queueExpanded} data-properties-expanded={propertiesExpanded}>
      {pinned && <div id={queueId} className={styles.queueFrame} data-expanded={queueExpanded} inert={!queueExpanded}>
        <div className={styles.queueRail}>{list()}</div>
      </div>}
      <div className={styles.detail}>{children(<DetailNavigation queue={queue} onOpen={onOpen} />, rails)}</div>
      {showProperties && <div id={propertiesId} className={styles.propertiesFrame}
        data-expanded={propertiesExpanded} inert={!propertiesExpanded}>
        <ScrollArea scrollbarSize="thin" className={styles.aside}
          viewportProps={{ size: 0, role: 'complementary', 'aria-label': t('属性和交接记录'), className: styles.asideViewport }}>
          {aside(() => {})}
        </ScrollArea>
      </div>}
    </article>
  )
}
