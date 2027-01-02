'use client'

import { useLayoutEffect, useRef, useState, useId, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { PanelLeft, PanelLeftClose, PanelLeftOpen, PanelRight, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { generation } from '@/lib/cloud/scope'
import { t } from '@/lib/i18n'
import type { Requirement } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Tip } from '@/components/ui/tip'
import { FollowCitation } from '../discussion/sources'
import { DetailDivider } from './detail-divider'
import { RequirementQueue, type useDetailQueue } from './requirement-queue'
import styles from './requirement-detail.module.scss'
import railStyles from './requirement-detail-rails.module.scss'

type CloseSheet = (after?: () => void) => void
type Side = 'left' | 'right'
export type DetailRailTab = 'properties' | 'activity' | 'assistant'
const railsPreferenceKey = 'railmark.requirement-detail-rails.v1'

function DetailRailToggle({ side, id, expanded, onToggle }: { side: Side, id: string, expanded: boolean, onToggle: () => void }) {
  const label = side === 'left'
    ? t(expanded ? '收起需求队列' : '展开需求队列')
    : t(expanded ? '收起右侧面板' : '展开右侧面板')
  const Icon = side === 'left' ? (expanded ? PanelLeftClose : PanelLeftOpen) : (expanded ? PanelRightClose : PanelRightOpen)
  return (
    <Tip content={label}>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} className={styles.railToggle}
        aria-expanded={expanded} aria-controls={id} onClick={onToggle}>
        <Icon aria-hidden="true" />
      </Button>
    </Tip>
  )
}

function DetailSheet({ side, title, children }: { side: Side, title: string, children: (close: CloseSheet) => ReactNode }) {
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

export type DetailRails = {
  queue: ReactNode
  properties: ReactNode
  narrow: boolean
  propertiesExpanded: boolean
  hasAssistant: boolean
  hasActivity: boolean
  show: (tab: DetailRailTab) => void
}

export function DetailLayout({ queue, onOpen, header, aside, asideFooter, assistant, hasAssistant, children, island }: {
  queue: ReturnType<typeof useDetailQueue>
  onOpen: (item: Requirement) => void
  header?: (rails: DetailRails) => ReactNode
  aside: (close: CloseSheet, toggle?: ReactNode) => ReactNode
  asideFooter?: ReactNode
  assistant?: (actionsHost: HTMLElement | null, switchToProperties: () => void) => ReactNode
  hasAssistant?: boolean
  children: (rails: DetailRails) => ReactNode
  island: boolean
}) {
  const container = useRef<HTMLElement>(null)
  const id = useId()
  const queueId = id + '-queue'
  const propertiesId = id + '-properties'
  const propsTabId = id + '-tab-properties'
  const activityTabId = id + '-tab-activity'
  const assistantTabId = id + '-tab-assistant'
  const propsPanelId = id + '-panel-properties'
  const activityPanelId = id + '-panel-activity'
  const assistantPanelId = id + '-panel-assistant'
  const [width, setWidth] = useState(0)
  const [collapsed, setCollapsed] = useState({ left: false, right: false })
  const [left, setLeft] = useState<number>()
  const [right, setRight] = useState<number>()
  const [tab, setTab] = useState<DetailRailTab>('properties')
  const [open, setOpen] = useState(false)
  const [assistantActionsHost, setAssistantActionsHost] = useState<HTMLElement | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const assistantEnabled = !!hasAssistant && !!assistant
  const hasActivity = !!asideFooter
  const tabs: DetailRailTab[] = [
    'properties',
    ...(hasActivity ? ['activity' as const] : []),
    ...(assistantEnabled ? ['assistant' as const] : []),
  ]
  const hasTabs = tabs.length > 1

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

  useLayoutEffect(() => {
    if (tab === 'assistant' && !assistantEnabled) setTab('properties')
    if (tab === 'activity' && !hasActivity) setTab('properties')
  }, [tab, assistantEnabled, hasActivity])

  const pinned = width >= 968 && queue.available
  const narrow = width < (island ? 827 : 740)
  const queueExpanded = pinned && !collapsed.left
  const propertiesExpanded = !narrow && !collapsed.right
  const overlay = narrow && open
  const desiredIslandRight = width < 1120 ? Math.max(304, Math.min(318, Math.round(width * 0.285))) : 344
  const maxRight = Math.max(248, Math.min(400, width - 440 - (queueExpanded ? 216 : 0)))
  const rightWidth = island ? Math.min(maxRight, desiredIslandRight) : Math.min(maxRight, right ?? Math.max(256, Math.min(308, Math.round(width * 0.25))))
  const leftLimit = Math.max(204, Math.min(340, width - 440 - (propertiesExpanded ? rightWidth : 0)))
  const leftWidth = Math.min(leftLimit, left ?? Math.min(256, Math.round(width * 0.21)))

  useLayoutEffect(() => {
    if (!narrow) setOpen(false)
    if (overlay) closeButton.current?.focus({ preventScroll: true })
  }, [overlay, narrow])

  function close(after?: () => void) {
    setOpen(false)
    if (overlay) requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
    after?.()
  }
  function persist(next: { left: boolean, right: boolean }) {
    setCollapsed(next)
    try { localStorage.setItem(railsPreferenceKey, JSON.stringify(next)) } catch { /* Session only. */ }
  }
  function show(next: DetailRailTab) {
    trigger.current = document.activeElement as HTMLElement
    const resolved = next === 'assistant' && !assistantEnabled
      ? 'properties'
      : next === 'activity' && !hasActivity
        ? 'properties'
        : next
    setTab(resolved)
    if (narrow) setOpen(true)
    else if (collapsed.right) persist({ ...collapsed, right: false })
  }
  const toggle = (side: Side) => persist({ ...collapsed, [side]: !collapsed[side] })
  const list = (dismiss?: CloseSheet) => <RequirementQueue queue={queue} onOpen={item => dismiss ? dismiss(() => onOpen(item)) : onOpen(item)} />
  const rails: DetailRails = {
    queue: pinned ? <DetailRailToggle side="left" id={queueId} expanded={queueExpanded} onToggle={() => toggle('left')} /> :
      queue.available && <DetailSheet side="left" title={t('需求队列')}>{list}</DetailSheet>,
    properties: narrow ? (
      <Tip content={t('打开属性')}>
        <Button size="icon-sm" variant="ghost" aria-label={t('打开属性')} className={styles.railToggle} onClick={() => show(tab)}>
          <PanelRight aria-hidden="true" />
        </Button>
      </Tip>
    ) : <DetailRailToggle side="right" id={propertiesId} expanded={propertiesExpanded} onToggle={() => toggle('right')} />,
    narrow, propertiesExpanded, hasAssistant: assistantEnabled, hasActivity, show,
  }
  const layout = { '--queue-track': (queueExpanded ? leftWidth : 0) + 'px', '--properties-track': (propertiesExpanded ? rightWidth : 0) + 'px' } as CSSProperties
  const tabIdOf = (tKey: DetailRailTab) => tKey === 'properties' ? propsTabId : tKey === 'activity' ? activityTabId : assistantTabId
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const idx = Math.max(0, tabs.indexOf(tab))
    const next: DetailRailTab | undefined =
      event.key === 'Home' ? tabs[0]
        : event.key === 'End' ? tabs[tabs.length - 1]
          : event.key === 'ArrowRight' ? tabs[(idx + 1) % tabs.length]
            : event.key === 'ArrowLeft' ? tabs[(idx - 1 + tabs.length) % tabs.length]
              : undefined
    if (!next) return
    event.preventDefault()
    setTab(next)
    document.getElementById(tabIdOf(next))?.focus()
  }

  const railNode = (
    <aside id={propertiesId} className={railStyles.propertiesFrame} data-island={island} data-overlay={overlay}
      aria-label={t('属性与助手')} hidden={!propertiesExpanded && !overlay}
      onKeyDown={e => { if (overlay && e.key === 'Escape' && !e.defaultPrevented) close() }}>
      {!island && propertiesExpanded && <DetailDivider frame={container} width={rightWidth} max={maxRight} resize={setRight} />}
      <div className={railStyles.sideInner}>
        <div className={railStyles.railHead}>
          {hasTabs ? (
            <div role="tablist" aria-label={t('属性与助手')} className={railStyles.railTabs}>
              <button id={propsTabId} type="button" role="tab" aria-selected={tab === 'properties'}
                aria-controls={propsPanelId} tabIndex={tab === 'properties' ? 0 : -1}
                className={railStyles.railTab} onKeyDown={onTabKeyDown} onClick={() => setTab('properties')}>{t('属性')}</button>
              {hasActivity && (
                <button id={activityTabId} type="button" role="tab" aria-selected={tab === 'activity'}
                  aria-controls={activityPanelId} tabIndex={tab === 'activity' ? 0 : -1}
                  className={railStyles.railTab} onKeyDown={onTabKeyDown} onClick={() => setTab('activity')}>{t('变更与日志')}</button>
              )}
              {assistantEnabled && (
                <button id={assistantTabId} type="button" role="tab" aria-selected={tab === 'assistant'}
                  aria-controls={assistantPanelId} tabIndex={tab === 'assistant' ? 0 : -1}
                  className={railStyles.railTab} onKeyDown={onTabKeyDown} onClick={() => setTab('assistant')}>{t('需求助手')}</button>
              )}
            </div>
          ) : <span className={railStyles.railStaticTitle}>{t('属性')}</span>}
          <div ref={setAssistantActionsHost} hidden={tab !== 'assistant'} className={railStyles.railActionsSlot} />
          {overlay && (
            <Tip content={t('返回正文')}>
              <Button ref={closeButton} type="button" variant="ghost" size="icon-sm"
                aria-label={t('返回正文')} className={railStyles.railCloseBtn} onClick={() => close()}>
                <PanelRightClose aria-hidden="true" />
              </Button>
            </Tip>
          )}
        </div>
        <div id={propsPanelId} className={railStyles.propsPane}
          role={hasTabs ? 'tabpanel' : 'complementary'}
          aria-labelledby={hasTabs ? propsTabId : undefined}
          aria-label={hasTabs ? undefined : t('需求属性')}
          hidden={tab !== 'properties'}>
          {island ? (
            <div className={railStyles.insetCard}>
              <ScrollArea scrollbarSize="thin" className={railStyles.cardScroll} viewportProps={{ size: 0, className: railStyles.cardViewport }}>
                {aside(close)}
              </ScrollArea>
            </div>
          ) : (
            <div className={railStyles.propsScroll}>{aside(close)}</div>
          )}
        </div>
        {hasActivity && (
          <div id={activityPanelId} className={railStyles.activityPane}
            role="tabpanel" aria-labelledby={activityTabId}
            hidden={tab !== 'activity'}>
            {island ? (
              <div className={railStyles.insetCard}>
                <ScrollArea scrollbarSize="thin" className={railStyles.cardScroll} viewportProps={{ size: 0, className: railStyles.cardViewport }}>
                  {asideFooter}
                </ScrollArea>
              </div>
            ) : (
              <div className={railStyles.propsScroll}>{asideFooter}</div>
            )}
          </div>
        )}
        {assistantEnabled && (
          <div id={assistantPanelId} role="tabpanel" aria-labelledby={assistantTabId}
            className={railStyles.assistantPane} hidden={tab !== 'assistant'}>
            {assistant(assistantActionsHost, () => setTab('properties'))}
          </div>
        )}
      </div>
    </aside>
  )

  return (
    <article ref={container} aria-label={t('需求详情')} className={styles.layout} data-island={island} style={layout}
      data-queue-expanded={queueExpanded} data-properties-expanded={propertiesExpanded}>
      {pinned && (
        <div id={queueId} className={styles.queueFrame} hidden={!queueExpanded}>
          <div className={styles.queueRail}>{list()}</div>
          {!island && queueExpanded && <DetailDivider frame={container} left width={leftWidth} max={leftLimit} resize={setLeft} />}
        </div>
      )}
      <div className={styles.detail}>
        {header && <div className={styles.detailHeaderSlot} inert={overlay}>{header(rails)}</div>}
        <div className={styles.studioBody}>
          <ScrollArea className={styles.mainScroll} inert={overlay} viewportProps={{ size: 0, className: styles.mainViewport }}>
            {children(rails)}
          </ScrollArea>
          {island && railNode}
        </div>
      </div>
      {!island && railNode}
    </article>
  )
}
