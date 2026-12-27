'use client'

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './workspace-header.module.scss'

const DESKTOP_HEADER_QUERY = '(min-width: 48rem)'
const WIDE_HEADER_QUERY = '(min-width: 64rem)'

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
  setTabsNode: (node: HTMLDivElement | null) => void
  setActionsNode: (node: HTMLDivElement | null) => void
  settingsOpen: boolean
}

const WorkspaceHeaderContext = createContext<WorkspaceHeaderContextValue | null>(null)

export function WorkspaceHeaderProvider({ children, settingsOpen = false }: { children: ReactNode, settingsOpen?: boolean }) {
  const [tabsNode, setTabsEl] = useState<HTMLDivElement | null>(null)
  const [actionsNode, setActionsEl] = useState<HTMLDivElement | null>(null)
  const setTabsNode = useCallback((node: HTMLDivElement | null) => setTabsEl(node), [])
  const setActionsNode = useCallback((node: HTMLDivElement | null) => setActionsEl(node), [])
  const value = useMemo(
    () => ({ tabsNode, actionsNode, setTabsNode, setActionsNode, settingsOpen }),
    [tabsNode, actionsNode, setTabsNode, setActionsNode, settingsOpen],
  )
  return <WorkspaceHeaderContext.Provider value={value}>{children}</WorkspaceHeaderContext.Provider>
}

export function useHasWorkspaceHeader() {
  const hasProvider = useContext(WorkspaceHeaderContext) !== null
  const isDesktop = useMediaQuery(DESKTOP_HEADER_QUERY)
  return hasProvider && isDesktop
}

export function useHasWideWorkspaceHeader() {
  const hasProvider = useContext(WorkspaceHeaderContext) !== null
  const isWide = useMediaQuery(WIDE_HEADER_QUERY)
  return hasProvider && isWide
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
