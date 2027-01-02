'use client'

import { t } from '@/lib/i18n'
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { Requirement } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { dismissAllTips } from '@/components/ui/tip'
import { GitPanelContent } from '../git/git-panel-content'
import styles from './shell.module.scss'

interface WorkspacePanelsProps {
  children: ReactNode
  hidden?: boolean
  routeKey?: string
  request?: GitRequest
  onClose: () => void
  onProject: (id: number, source: GitRequest) => void
  onConflict: (requirement: Requirement, source: GitRequest) => void
}

const shortWindowQuery = '(max-height: 28rem)'

function subscribeToWindowHeight(listener: () => void): () => void {
  const media = matchMedia(shortWindowQuery)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

export function WorkspacePanels({ children, hidden, routeKey, request, onClose, onProject, onConflict }: WorkspacePanelsProps) {
  const [displayed, setDisplayed] = useState(request)
  const [prevRouteKey, setPrevRouteKey] = useState(routeKey)
  const routeChanged = prevRouteKey !== routeKey
  if (routeChanged) setPrevRouteKey(routeKey)

  if (request && request !== displayed) setDisplayed(request)
  else if (!request && displayed && routeChanged) setDisplayed(undefined)

  // 最大化只隐藏需求内容和分隔条，不改分栏尺寸，所以还原后回到最大化前的高度；关闭后下次打开回到常规分栏。
  const [maximized, setMaximized] = useState(false)
  if (!request && maximized) setMaximized(false)

  const groupRef = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const handle = useRef<HTMLDivElement>(null)
  const shortWindow = useSyncExternalStore(subscribeToWindowHeight, () => matchMedia(shortWindowQuery).matches, () => false)
  const closing = !request && !!displayed && !routeChanged

  useLayoutEffect(() => {
    if (hidden) {
      const active = document.activeElement
      if (active instanceof HTMLElement && groupRef.current?.contains(active)) active.blur()
    }
    dismissAllTips()
  }, [hidden, routeKey])

  useLayoutEffect(() => {
    if (!closing) return
    const panel = pane.current
    const separator = handle.current
    if (!panel || !separator || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplayed(undefined)
      return
    }

    const timing = { duration: 140, easing: 'cubic-bezier(0.55, 0, 1, 0.45)', fill: 'forwards' } as const
    const slide = panel.animate([
      { flexGrow: getComputedStyle(panel).flexGrow, opacity: 1 },
      { flexGrow: 0, opacity: 0 },
    ], timing)
    const shrink = separator.animate([{ height: getComputedStyle(separator).height }, { height: '0px' }], timing)
    let active = true
    const finish = () => {
      if (!active) return
      active = false
      window.clearTimeout(fallbackTimer)
      setDisplayed(undefined)
    }
    const fallbackTimer = window.setTimeout(finish, 180)
    const onVisibility = () => { if (document.hidden) finish() }
    document.addEventListener('visibilitychange', onVisibility)
    void slide.finished.finally(finish)
    return () => {
      active = false
      window.clearTimeout(fallbackTimer)
      document.removeEventListener('visibilitychange', onVisibility)
      slide.cancel()
      shrink.cancel()
    }
  }, [closing])

  const gitOpen = !!displayed && !maximized
  return (
    <ResizablePanelGroup elementRef={groupRef} orientation="vertical" inert={hidden}
      data-git-open={gitOpen ? 'true' : undefined}
      className={`min-h-0 flex-1 touch-auto! ${hidden ? 'hidden!' : ''}`}>
      <ResizablePanel id="workspace-content" minSize="25%" inert={maximized}
        data-git-open={gitOpen ? 'true' : undefined}
        className={`touch-auto! ${styles.contentPane} ${maximized ? 'hidden!' : ''}`} style={{ overflow: 'hidden' }}>
        <div className={styles.contentInner}>{children}</div>
      </ResizablePanel>
      {displayed && (
        <>
          <ResizableHandle
            elementRef={handle}
            disabled={closing || maximized}
            aria-label={t('调整 Git 面板高度')}
            className={`${maximized ? 'hidden!' : ''} ${styles.gitHandle}`}
          >
            <span aria-hidden="true" className={styles.gitHandlePill} />
          </ResizableHandle>
          <ResizablePanel id="git-pane" elementRef={pane} defaultSize={shortWindow ? '72%' : '44%'} minSize="30%"
            className="touch-auto!" style={{ overflow: 'hidden' }}>
            <div className={styles.gitDockWrap}>
              <aside id="git-panel" aria-label={t('Git 面板')} inert={closing}
                className={`${styles.gitDock} rm-enter-panel`}>
                <div className={styles.gitDockInner}>
                  <GitPanelContent
                    key={`${displayed.projectId??displayed.delivery?.projectId}:${displayed.path}:${displayed.requirementId ?? ''}:${displayed.directoryId}:${displayed.delivery?.group ?? ''}:${displayed.delivery?.baseBranch ?? ''}:${displayed.delivery?.branch ?? ''}`}
                    request={displayed}
                    maximized={maximized}
                    onMaximize={() => setMaximized(value => !value)}
                    onClose={onClose}
                    onProject={onProject}
                    onConflict={onConflict}
                  />
                </div>
              </aside>
            </div>
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  )
}
