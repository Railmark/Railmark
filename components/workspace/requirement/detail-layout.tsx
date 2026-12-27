'use client'

import { useInbox } from '@/lib/discussion/inbox'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DetailDivider } from './detail-divider'
import type { CSSProperties } from 'react'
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
  return <Button type="button" variant="ghost" size="icon-sm" title={label} aria-label={label} className={styles.railToggle}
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

type Tab = 'handoff' | 'discussion' | 'properties'
export type DetailRails = {
  queue: ReactNode
  properties: ReactNode
  narrow: boolean
  hasHandoff: boolean
  show: (tab: Tab) => void
}

export function DetailLayout({ queue, onOpen, aside, children, island, handoff, discussion, count, requirementId }: {
  queue: ReturnType<typeof useDetailQueue>
  onOpen: (item: Requirement) => void
  aside: (close: CloseSheet, toggle?: ReactNode) => ReactNode
  children: (navigation: ReactNode, rails: DetailRails) => ReactNode
  island: boolean
  handoff: ReactNode
  discussion: ReactNode
  count: number
  requirementId: number
}) {
  const container = useRef<HTMLElement>(null)
  const id = useId()
  const queueId = id + '-queue'
  const propertiesId = id + '-properties'
  const [width, setWidth] = useState(0)
  const [collapsed, setCollapsed] = useState({ left: false, right: false })
  const [left, setLeft] = useState<number>()
  const [right, setRight] = useState<number>()
  const [tab, setTab] = useState<Tab>(handoff ? 'handoff' : 'discussion')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const hasHandoff = !!handoff
  const target = useInbox(s => s.target)
  useLayoutEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(railsPreferenceKey) ?? 'null')
      setCollapsed({ left: saved?.left === true, right: saved?.right === true })
    } catch { /* Storage can be disabled. */ }
    const node = container.current!
    const measure = () => setWidth(node.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    measure()
    return () => observer.disconnect()
  }, [])
  const pinned = !island && width >= 968 && queue.available
  const narrow = width < (island ? 827 : 740)
  const queueExpanded = pinned && !collapsed.left
  const propertiesExpanded = !narrow && (island || !collapsed.right)
  const overlay = island && narrow && open
  const limit = Math.max(238, Math.min(360, width - 462 - (queueExpanded ? 204 : 0)))
  const rightWidth = island ? Math.max(280, Math.min(324, Math.round(width * .285))) :
    Math.min(limit, right ?? Math.max(246, Math.min(292, Math.round(width * .244))))
  const leftLimit = Math.max(204, Math.min(340, width - 462 - (propertiesExpanded ? rightWidth : 0)))
  const leftWidth = Math.min(leftLimit, left ?? Math.min(260, Math.round(width * .22)))
  useLayoutEffect(() => {
    if (tab === 'handoff' && !hasHandoff) setTab('discussion')
  }, [tab, hasHandoff])
  useLayoutEffect(() => {
    if (!island || target?.requirementId !== requirementId) return
    setTab(target.commentId || !hasHandoff ? 'discussion' : 'handoff')
    setOpen(true)
  }, [target, island, requirementId, hasHandoff])
  useLayoutEffect(() => {
    if (!narrow) setOpen(false)
    if (overlay) closeButton.current?.focus({ preventScroll: true })
  }, [overlay, narrow])

  function close(after?: () => void) {
    setOpen(false)
    if (overlay) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
    after?.()
  }
  function show(next: Tab) {
    trigger.current = document.activeElement as HTMLElement
    setTab(next)
    setOpen(narrow)
  }
  function toggle(side: Side) {
    const next = { ...collapsed, [side]: !collapsed[side] }
    setCollapsed(next)
    try { localStorage.setItem(railsPreferenceKey, JSON.stringify(next)) } catch { /* Session only. */ }
  }

  const list = (dismiss?: CloseSheet) => <RequirementQueue queue={queue}
    onOpen={item => dismiss ? dismiss(() => onOpen(item)) : onOpen(item)} />
  const propertyToggle = <DetailRailToggle side="right" id={propertiesId} expanded={propertiesExpanded} onToggle={() => toggle('right')} />
  const rails: DetailRails = {
    queue: pinned ? <DetailRailToggle side="left" id={queueId} expanded={queueExpanded} onToggle={() => toggle('left')} /> :
      queue.available && <DetailSheet side="left" title={t('需求队列')}>{list}</DetailSheet>,
    properties: island ? narrow && <Button size="icon-sm" variant="ghost" aria-label={t('打开属性和交接记录')}
      onClick={() => show(tab)}><PanelRight /></Button> : narrow ?
      <DetailSheet side="right" title={t('属性和交接记录')}>{aside}</DetailSheet> : !propertiesExpanded && propertyToggle,
    narrow, show, hasHandoff: !!handoff,
  }
  const layout = {
    '--queue-track': (queueExpanded ? leftWidth : 0) + 'px',
    '--properties-track': (propertiesExpanded ? rightWidth : 0) + 'px',
  } as CSSProperties

  return (
    <article ref={container} className={styles.layout} data-island={island} style={layout}
      data-queue-expanded={queueExpanded} data-properties-expanded={propertiesExpanded}>
      {pinned && <div id={queueId} className={styles.queueFrame} hidden={!queueExpanded}>
        <div className={styles.queueRail}>{list()}</div>
        {queueExpanded && <DetailDivider frame={container} left width={leftWidth} max={leftLimit} resize={setLeft} />}
      </div>}
      <div className={styles.detail} inert={overlay}>
        <ScrollArea className={styles.mainScroll} viewportProps={{ size: 0, className: styles.mainViewport }}>
          {children(<DetailNavigation queue={queue} onOpen={onOpen} />, rails)}
        </ScrollArea>
      </div>
      {(island || !narrow) && <div id={propertiesId} className={styles.propertiesFrame} data-overlay={overlay}
        hidden={!propertiesExpanded && !overlay}
        onKeyDown={e => { if (overlay && e.key === 'Escape' && !e.defaultPrevented) close() }}>
        {!island && propertiesExpanded && <DetailDivider frame={container} width={rightWidth} max={limit} resize={setRight} />}
        <div className={styles.sideInner}>
          {island && <div className={styles.sideTabs}>
            <Tabs value={tab} onValueChange={key => setTab(key as Tab)} className="min-w-0 flex-1">
              <TabsList aria-label={t('需求详情')} className="w-full">
                {handoff && <TabsTrigger className="flex-1" value="handoff">{t('交接')}</TabsTrigger>}
                <TabsTrigger className="flex-1" value="discussion">{t('讨论')} {count}</TabsTrigger>
                <TabsTrigger className="flex-1" value="properties">{t('属性')}</TabsTrigger>
              </TabsList>
            </Tabs>
            {overlay && <Button ref={closeButton} variant="ghost" size="icon-sm" aria-label={t('返回正文')} onClick={() => close()}><PanelRightClose /></Button>}
          </div>}
          <ScrollArea className={styles.aside} viewportProps={{ size: 0, role: 'complementary',
            'aria-label': t('属性和交接记录'), className: styles.asideViewport }}>
            {island && <div hidden={tab !== 'handoff'}>{handoff}</div>}
            {island && <div hidden={tab !== 'discussion'}><FollowCitation value={close}>{discussion}</FollowCitation></div>}
            <div hidden={island && tab !== 'properties'}>{aside(close, !island && propertyToggle)}</div>
          </ScrollArea>
        </div>
      </div>}
    </article>
  )
}
