'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import styles from './loading-swap.module.scss'

export function LoadingSwap({ loading, fallback, children, className, page, label }: {
  loading: boolean, fallback: ReactNode, children: ReactNode, className?: string, page?: string, label?: string
}) {
  const [previous, setPrevious] = useState(loading ? { page } : null)
  const pending = previous !== null && previous.page === page
  const layer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (loading) {
      if (!pending) setPrevious({ page })
      return
    }
    if (!previous) return
    const exit = !document.hidden && layer.current?.getAnimations?.()[0]
    if (!pending || !exit) {
      setPrevious(null)
      return
    }
    // A second request can cancel the exit before its promise settles.
    let current = true
    const finish = () => { if (current) setPrevious(null) }
    // WebKit may pause animation promises while the desktop window is hidden.
    const timeout = window.setTimeout(finish, 500)
    document.addEventListener('visibilitychange', finish)
    void exit.finished.then(finish, finish)
    return () => {
      current = false
      window.clearTimeout(timeout)
      document.removeEventListener('visibilitychange', finish)
    }
  }, [loading, pending, previous, page])

  return <div className={cn(styles.stage, className)} data-page={page} aria-busy={loading}>
    {loading && label && <span role="status" className="sr-only">{label}</span>}
    {(loading || pending) && <div ref={layer} className={loading ? styles.pending : styles.leaving}
      inert={!!label || !loading} aria-hidden={!!label || !loading || undefined}>{fallback}</div>}
    {!loading && <div className={pending ? styles.reveal : undefined}>{children}</div>}
  </div>
}
