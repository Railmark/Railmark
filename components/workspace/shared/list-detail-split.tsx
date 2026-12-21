'use client'

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { GroupImperativeHandle } from 'react-resizable-panels'
import { t } from '../../../lib/i18n'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../../ui/resizable'
import styles from './list-detail-split.module.scss'

// Each directory keeps its existing default proportions and mobile breakpoint.
const dimensions = {
  pool: { breakpoint: 864, min: 272, max: 560, defaultMax: 450, ratio: 0.31, detailMin: 480 },
  squads: { breakpoint: 672, min: 208, max: 440, defaultMax: 300, ratio: 0.25, detailMin: 400 },
  projects: { breakpoint: 848, min: 242, max: 500, defaultMax: 360, ratio: 0.25, detailMin: 455 },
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
    aria-expanded={!pane.collapsed} aria-controls={pane.id} className={cn(styles.toggle, className)}>
    {pane.collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
  </Button>
}

export function ListDetailSplit({ pane, list, children, mobileDetail, className }: {
  pane: ListPane, list: ReactNode, children: ReactNode, mobileDetail: boolean, className?: string
}) {
  const { id, spec, desktop, collapsed, width, savedWidth } = pane
  const group = useRef<GroupImperativeHandle>(null)
  const detailId = `${id}-detail`
  const showList = desktop ? !collapsed : !mobileDetail
  const showDetail = desktop || mobileDetail
  const resizable = desktop && !collapsed
  const available = width - (resizable ? 16 : 0)
  const defaultWidth = Math.max(spec.min, Math.min(spec.defaultMax, Math.round(available * spec.ratio)))
  const listWidth = Math.max(spec.min, Math.min(savedWidth ?? defaultWidth, spec.max, available - spec.detailMin))

  useLayoutEffect(() => {
    if (!width) return
    const percent = resizable ? 100 * listWidth / available : showList ? 100 : 0
    // The separator and pixel constraints may change in this commit.
    const frame = requestAnimationFrame(() => group.current?.setLayout({ [id]: percent, [detailId]: 100 - percent }))
    return () => cancelAnimationFrame(frame)
  }, [width, available, resizable, listWidth, showList, id, detailId])

  return <ResizablePanelGroup orientation="horizontal" groupRef={group} elementRef={pane.setElement}
    className={cn(styles.split, className)} data-narrow={!desktop || undefined} style={{ overflow: 'visible' }}
    onLayoutChanged={(layout, meta) => {
      if (meta.isUserInteraction && resizable && layout[id] > 0) pane.storeWidth(Math.round(available * layout[id] / 100))
    }}>
    <ResizablePanel id={id} minSize={resizable ? spec.min : 0}
      maxSize={resizable ? spec.max : '100%'} defaultSize={`${spec.ratio * 100}%`}
      inert={!showList} data-list-pane="" style={{ overflow: 'visible' }}>
      <div hidden={!showList} className={styles.pane}>{list}</div>
    </ResizablePanel>
    {resizable && <ResizableHandle className={styles.separator} aria-label={t('调整列表与详情宽度')}
      disableDoubleClick onDoubleClick={() => pane.storeWidth()} />}
    <ResizablePanel id={detailId} minSize={resizable ? spec.detailMin : 0}
      inert={!showDetail} style={{ overflow: 'visible' }}>
      <div hidden={!showDetail} className={styles.pane}>{children}</div>
    </ResizablePanel>
  </ResizablePanelGroup>
}
