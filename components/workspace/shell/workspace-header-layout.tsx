'use client'

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './workspace-header.module.scss'

const DESKTOP_HEADER_QUERY = '(min-width: 48rem)'
const WIDE_HEADER_QUERY = '(min-width: 72.5rem)'
export const WIDE_HEADER_MIN_PX = 1060

function useMediaQuery(query: string) {
  const subscribe = useCallback((callback: () => void) => {
    const media = window.matchMedia(query)
    media.addEventListener('change', callback)
    return () => media.removeEventListener('change', callback)
  }, [query])
  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query])
  return useSyncExternalStore(subscribe, getSnapshot, () => true)
}

interface WorkspaceHeaderContextValue {
  tabsNode: HTMLDivElement | null
  actionsNode: HTMLDivElement | null
  setHeaderNode: (node: HTMLElement | null) => void
  setTabsNode: (node: HTMLDivElement | null) => void
  setActionsNode: (node: HTMLDivElement | null) => void
  headerWidth: number | null
  settingsOpen: boolean
}

const WorkspaceHeaderContext = createContext<WorkspaceHeaderContextValue | null>(null)

export function WorkspaceHeaderProvider({ children, settingsOpen = false }: { children: ReactNode, settingsOpen?: boolean }) {
  const [headerNode, setHeaderEl] = useState<HTMLElement | null>(null)
  const [tabsNode, setTabsEl] = useState<HTMLDivElement | null>(null)
  const [actionsNode, setActionsEl] = useState<HTMLDivElement | null>(null)
  const [headerWidth, setHeaderWidth] = useState<number | null>(null)
  const setHeaderNode = useCallback((node: HTMLElement | null) => setHeaderEl(node), [])
  const setTabsNode = useCallback((node: HTMLDivElement | null) => setTabsEl(node), [])
  const setActionsNode = useCallback((node: HTMLDivElement | null) => setActionsEl(node), [])

  useLayoutEffect(() => {
    const target = headerNode ?? tabsNode?.closest('header') ?? actionsNode?.closest('header') ?? null
    if (!target) {
      setHeaderWidth(null)
      return
    }
    const measure = () => {
      const next = Math.round(target.getBoundingClientRect().width)
      setHeaderWidth(prev => (prev === next ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    return () => observer.disconnect()
  }, [headerNode, tabsNode, actionsNode])

  const value = useMemo(
    () => ({ tabsNode, actionsNode, setHeaderNode, setTabsNode, setActionsNode, headerWidth, settingsOpen }),
    [tabsNode, actionsNode, setHeaderNode, setTabsNode, setActionsNode, headerWidth, settingsOpen],
  )
  return <WorkspaceHeaderContext.Provider value={value}>{children}</WorkspaceHeaderContext.Provider>
}

export function useWorkspaceHeaderRef() {
  return useContext(WorkspaceHeaderContext)?.setHeaderNode
}

export function useHasWorkspaceHeader() {
  const hasProvider = useContext(WorkspaceHeaderContext) !== null
  const isDesktop = useMediaQuery(DESKTOP_HEADER_QUERY)
  return hasProvider && isDesktop
}

export function useHasWideWorkspaceHeader() {
  const ctx = useContext(WorkspaceHeaderContext)
  const isDesktop = useMediaQuery(DESKTOP_HEADER_QUERY)
  const fallbackWide = useMediaQuery(WIDE_HEADER_QUERY)
  if (!ctx || !isDesktop) return false
  return ctx.headerWidth !== null ? ctx.headerWidth >= WIDE_HEADER_MIN_PX : fallbackWide
}

export function WorkspaceHeaderTabsTarget() {
  const ctx = useContext(WorkspaceHeaderContext)
  if (!ctx) return null
  return <div ref={ctx.setTabsNode} className={styles.tabsSlot} />
}

export function WorkspaceHeaderActionsTarget() {
  const ctx = useContext(WorkspaceHeaderContext)
  if (!ctx) return null
  return <div ref={ctx.setActionsNode} className={styles.actionsSlot} />
}

/**
 * Lifts a workspace page's view switcher (`tabs`) and primary actions (`actions`)
 * into the universal top canvas header bar (Option A). When mounted standalone
 * (e.g. isolated tests without WorkspaceHeaderProvider), callers fall back to
 * rendering their local toolbar inline.
 */
export function WorkspaceHeaderSlot({
  tabs,
  actions,
  active = true,
  layer = 'workspace',
}: {
  tabs?: ReactNode
  actions?: ReactNode
  active?: boolean
  layer?: 'workspace' | 'settings'
}) {
  const ctx = useContext(WorkspaceHeaderContext)
  if (!ctx || !active || (layer === 'workspace' && ctx.settingsOpen)) return null
  return (
    <>
      {tabs && ctx.tabsNode ? createPortal(tabs, ctx.tabsNode) : null}
      {actions && ctx.actionsNode ? createPortal(actions, ctx.actionsNode) : null}
    </>
  )
}
