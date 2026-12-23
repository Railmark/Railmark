'use client'

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { GroupImperativeHandle } from 'react-resizable-panels'
import { t } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import styles from './list-detail-split.module.scss'

// Each directory keeps its existing default proportions and mobile breakpoint.
const dimensions = {
  pool: { breakpoint: 864, min: 272, max: 560, defaultMax: 450, ratio: 0.31, detailMin: 480 },
  squads: { breakpoint: 672, min: 208, max: 440, defaultMax: 300, ratio: 0.25, detailMin: 400 },
  projects: { breakpoint: 848, min: 242, max: 500, defaultMax: 360, ratio: 0.25, detailMin: 455 },
  bots: { breakpoint: 864, min: 256, max: 420, defaultMax: 304, ratio: 0.25, detailMin: 480 },
}

interface Preference { width?: number, collapsed?: boolean }
const viewportSelector = '[data-slot="scroll-area-viewport"]'

function readPreference(key: string): Preference {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null')
    return {
      width: Number.isFinite(value?.width) && value.width > 0 ? value.width : undefined,
      collapsed: value?.collapsed === true,
    }
  } catch {
    return {}
  }
}

export function useListPane(page: keyof typeof dimensions, hasDetail: boolean) {
  const id = useId()
  const key = `railmark.list-pane.v1.${page}`
  const spec = dimensions[page]
  const preference = useRef<Preference>({})
  const [saved, setSaved] = useState<Preference>({})
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const position = useRef<{ viewport: HTMLElement, top: number }>(null)
  const desktop = width >= spec.breakpoint
  const collapsed = desktop && hasDetail && saved.collapsed === true

  useLayoutEffect(() => {
    preference.current = readPreference(key)
    setSaved(preference.current)
  }, [key])

  useLayoutEffect(() => {
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])

  function store(next: Partial<Preference>) {
    const updated = { ...preference.current, ...next }
    preference.current = updated
    setSaved(updated)
    try { localStorage.setItem(key, JSON.stringify(updated)) } catch { /* The preference still applies to this view. */ }
  }

  function toggle() {
    if (!collapsed && element) {
      const viewport = element.querySelector<HTMLElement>(`[data-list-pane] ${viewportSelector}`)
        ?? element.closest<HTMLElement>(viewportSelector)
      if (viewport) position.current = { viewport, top: viewport.scrollTop }
    }
    store({ collapsed: !collapsed })
  }

  useLayoutEffect(() => {
    if (collapsed || !position.current) return
    const { viewport, top } = position.current
    position.current = null
    if (viewport.isConnected) viewport.scrollTop = top
  }, [collapsed])

  return { id, spec, desktop, width, collapsed, savedWidth: saved.width, setElement, toggle,
    storeWidth: (value?: number) => store({ width: value }) }
}

export type ListPane = ReturnType<typeof useListPane>

export function ListPaneToggle({ pane, className }: { pane: ListPane, className?: string }) {
  if (!pane.desktop) return null
  const label = pane.collapsed ? t('展开左侧列表') : t('收起左侧列表')
  return <Button type="button" size="icon-xs" variant="ghost" title={label} onClick={pane.toggle}
    aria-expanded={!pane.collapsed} aria-controls={`${pane.id}-list`} className={cn(styles.toggle, className)}>
    {pane.collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
  </Button>
}

export function ListDetailSplit({ pane, list, listHeader, children, mobileDetail, flush, seamless, className }: {
  pane: ListPane, list: ReactNode, listHeader?: ReactNode, children: ReactNode, mobileDetail: boolean, flush?: boolean, seamless?: boolean, className?: string
}) {
  const { id, spec, desktop, collapsed, width, savedWidth } = pane
  const group = useRef<GroupImperativeHandle>(null)
  const prevCollapsed = useRef<boolean | null>(null)
  const [anim, setAnim] = useState<'collapsing-start' | 'collapsing-run' | 'expanding-start' | 'expanding-run'>()
  const [draggingEdge, setDraggingEdge] = useState(false)
  const suppressClickRef = useRef(false)
  const detailId = `${id}-detail`
  const available = width - (seamless ? 10 : flush ? 1 : 16)
  const defaultWidth = Math.max(spec.min, Math.min(spec.defaultMax, Math.round(available * spec.ratio)))
  const listWidth = Math.max(spec.min, Math.min(savedWidth ?? defaultWidth, spec.max, available - spec.detailMin))

  useEffect(() => {
    if (!desktop) {
      prevCollapsed.current = null
      setAnim(undefined)
      return
    }
    if (prevCollapsed.current === null) {
      prevCollapsed.current = collapsed
      return
    }
    if (prevCollapsed.current === collapsed) return
    prevCollapsed.current = collapsed
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setAnim(undefined)
      return
    }
    const kind = collapsed ? 'collapsing' : 'expanding'
    setAnim(`${kind}-start`)
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setAnim(`${kind}-run`))
    })
    const timer = window.setTimeout(() => setAnim(undefined), collapsed ? 200 : 230)
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      window.clearTimeout(timer)
    }
  }, [desktop, collapsed])

  const animating = Boolean(anim)
  const collapsing = anim?.startsWith('collapsing')
  const showList = desktop ? (!collapsed || Boolean(collapsing)) : !mobileDetail
  const showDetail = desktop || mobileDetail
  const resizable = desktop && !collapsed && !animating
  const listMode = animating ? 'animating' : showList ? 'open' : collapsed && listHeader && !seamless ? 'rail' : 'hidden'

  useLayoutEffect(() => {
    if (!resizable || available <= 0) return
    const percent = 100 * listWidth / available
    // The separator and pixel constraints may change in this commit.
    const frame = requestAnimationFrame(() => group.current?.setLayout({ [id]: percent, [detailId]: 100 - percent }))
    return () => cancelAnimationFrame(frame)
  }, [available, resizable, listWidth, id, detailId])

  function onEdgePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (collapsed || !resizable || event.button !== 0 || event.pointerType === 'touch') return
    const startX = event.clientX
    const startW = listWidth
    let moved = false
    let latestW = startW
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      if (!moved && Math.abs(dx) < 3) return
      if (!moved) { moved = true; setDraggingEdge(true) }
      latestW = Math.max(spec.min, Math.min(spec.max, available - spec.detailMin, Math.round(startW + dx)))
      const pct = available > 0 ? 100 * latestW / available : 25
      group.current?.setLayout({ [id]: pct, [detailId]: 100 - pct })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (moved) {
        suppressClickRef.current = true
        window.setTimeout(() => { suppressClickRef.current = false }, 0)
        setDraggingEdge(false)
        pane.storeWidth(latestW)
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  return <ResizablePanelGroup orientation="horizontal" groupRef={group} elementRef={pane.setElement}
    className={cn(styles.split, className)} data-narrow={!desktop || undefined} data-list-mode={listMode}
    data-anim={anim} data-has-rail={listHeader && !seamless ? 'true' : undefined}
    data-detail-visible={showDetail} data-flush={flush || undefined} data-seamless={seamless || undefined}
    data-dragging={draggingEdge || undefined}
    style={{ overflow: 'visible', '--pane-w': `${Math.max(listWidth, spec.min)}px` } as CSSProperties}
    onLayoutChanged={(layout, meta) => {
      if (meta.isUserInteraction && resizable && layout[id] > 0) pane.storeWidth(Math.round(available * layout[id] / 100))
    }}>
    <ResizablePanel id={id} minSize={resizable ? spec.min : 0}
      maxSize={resizable ? spec.max : '100%'} defaultSize={`${spec.ratio * 100}%`}
      data-list-pane="" style={{ overflow: animating ? 'hidden' : 'visible' }}>
      {listHeader && (seamless ? showList : (showList || collapsed)) && <div className={styles.listBar} data-collapsed={collapsed || undefined}>
        {!seamless && <ListPaneToggle pane={pane} />}
        {!collapsed && listHeader}
      </div>}
      <div id={`${id}-list`} hidden={!showList} className={cn(listHeader ? undefined : styles.pane, styles.listInner)}>{list}</div>
    </ResizablePanel>
    {resizable && <ResizableHandle className={styles.separator} aria-label={t('调整列表与详情宽度')}
      disableDoubleClick onDoubleClick={() => pane.storeWidth()} />}
    <ResizablePanel id={detailId} data-detail-pane="" minSize={resizable ? spec.detailMin : 0}
      style={{ overflow: 'visible' }}>
      {seamless && desktop && (
        <div className={styles.edgeZone} data-collapsed={collapsed || undefined}>
          <button
            type="button"
            className={styles.edgeToggle}
            data-collapsed={collapsed || undefined}
            title={collapsed ? t('展开左侧列表') : t('收起左侧列表')}
            aria-label={collapsed ? t('展开左侧列表') : t('收起左侧列表')}
            aria-expanded={!collapsed}
            aria-controls={`${id}-list`}
            onPointerDown={onEdgePointerDown}
            onClick={() => {
              if (suppressClickRef.current) { suppressClickRef.current = false; return }
              pane.toggle()
            }}
          >
            <span className={styles.chevronBarTop} aria-hidden />
            <span className={styles.chevronBarBot} aria-hidden />
          </button>
        </div>
      )}
      <div hidden={!showDetail} className={styles.pane}>{children}</div>
    </ResizablePanel>
  </ResizablePanelGroup>
}
