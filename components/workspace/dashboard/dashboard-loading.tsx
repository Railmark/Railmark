'use client'

import { t } from '../../../lib/i18n'
import { Skeleton } from '@heroui/react/skeleton'
import { useLayoutEffect, useSyncExternalStore, useRef, useState, type ReactNode } from 'react'
import type { View } from '../../../lib/types'
import { readDashboardView, useDashboardKey } from './dashboard-preference'
import type { BoardView } from './dashboard-data'
import styles from './dashboard-loading.module.scss'

function Bar({ width, height = 10 }: { width: string, height?: number }) {
  return <Skeleton animationType="none" className={styles.bar} style={{ width, height }} />
}

function PlaceholderCard({ heading = false }: { heading?: boolean }) {
  return <div className={styles.card}>
    <Bar width="53%" height={heading ? 16 : 13} />
    <Bar width="38%" />
    <Bar width="100%" height={4} />
    <Bar width="81%" />
    <Bar width="68%" />
    {heading && <Bar width="75%" />}
  </div>
}

function DashboardSkeleton({ view }: { view: BoardView }) {
  return <div className={styles.skeleton} aria-hidden="true" data-skeleton-view={view}>
    <div className={styles.tools}>
      <div><Bar width="4em" /><Bar width="4em" /><Bar width="4em" /></div>
      <div><Bar width="28%" height={26} /><Bar width="28%" height={26} /><Bar width="25%" height={26} /></div>
    </div>
    <div className={styles.line}><Bar width="15%" /><Bar width="8%" /></div>
    <div className={styles.risk}><PlaceholderCard heading /><PlaceholderCard heading /></div>
    <div className={styles.line}><Bar width="17%" height={13} /><Bar width="13%" /></div>
    {view === 'business' ? <div className={styles.columns}>
      {[0, 1, 2].map(i => <div key={i}><Bar width="100%" height={36} /><PlaceholderCard /><PlaceholderCard /></div>)}
    </div> : view === 'list' ? <div className={styles.list}>
      {[0, 1, 2, 3, 4].map(i => <div key={i}>
        <Bar width="14%" /><Bar width="35%" height={14} /><Bar width="17%" />
      </div>)}
    </div> : <div className={styles.chart}>
      <Bar width="100%" height={47} />
      {[16, 6, 27, 36, 12, 20].map(offset => <div key={offset}>
        <Bar width="21%" />
        <div style={{ paddingLeft: offset + '%' }}><Bar width="65%" height={18} /></div>
      </div>)}
    </div>}
  </div>
}

const subscribe = () => () => {}

// The static shell is visible before hydration and before a local profile is open.
// Keep it free of account-specific values and interactive controls.
export function DashboardStartup() {
  const opening = useSyncExternalStore(subscribe, () => t('正在打开 Railmark…'), () => '正在打开 Railmark…')
  return <main className={styles.startup} role="status">
    <span className="sr-only">{opening}</span>
    <div className={styles.sidebar} aria-hidden="true">
      <Bar width="38%" height={15} />
      {[92, 42, 52, 50, 72, 80, 68, 74].map(w => <Bar key={w} width={w + '%'} />)}
    </div>
    <div className={styles.canvas}>
      <div className={styles.line}><Bar width="8%" /><Bar width="12%" /></div>
      <DashboardSkeleton view="schedule" />
    </div>
  </main>
}

type Page = View | 'pool'

function WorkspaceSkeleton({ page }: { page: Page }) {
  const split = page === 'pool' || page === 'projects' || page === 'project' || page === 'requirement'
  const cards = page === 'team-bots' || page === 'team-squads' || page === 'team-workflow'
  const rows = <div className={styles.entries}>
    {[68, 86, 54, 79, 63, 75].map(width => <div key={width}>
      <Bar width="16%" height={8} />
      <Bar width={width + '%'} height={12} />
      <Bar width="36%" height={8} />
    </div>)}
  </div>
  return <div className={styles.skeleton} aria-hidden="true" data-skeleton-view={page}>
    <div className={styles.tools}>
      <div><Bar width="5em" /><Bar width="4em" /><Bar width="5em" /></div>
      <div><Bar width="42%" height={26} /><Bar width="24%" height={26} /><Bar width="25%" height={26} /></div>
    </div>
    {split ? <div className={styles.split}>
      {rows}
      <div className={styles.reader}>
        <div className={styles.line}><Bar width="12%" /><Bar width="20%" /></div>
        <Bar width="45%" height={18} />
        <div className={styles.line}><Bar width="13%" /><Bar width="10%" /><Bar width="15%" /><Bar width="12%" /></div>
        {[88, 64, 75].map(width => <div key={width}>
          <Bar width="16%" /><Bar width={width + '%'} /><Bar width="52%" />
        </div>)}
      </div>
    </div> : cards ? <div className={styles.columns}>
      {[0, 1, 2].map(i => <PlaceholderCard key={i} heading />)}
    </div> : rows}
  </div>
}

export function DashboardLoading({ loading, children, page = 'dashboard' }: {
  loading: boolean, children: ReactNode, page?: Page
}) {
  const key = useDashboardKey()
  const [placeholder, setPlaceholder] = useState(loading)
  const [view, setView] = useState(() => readDashboardView(key))
  const layer = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (loading) {
      setView(readDashboardView(key))
      setPlaceholder(true)
      return
    }
    if (!placeholder || !layer.current) return
    const animations = [...layer.current.getAnimations(), ...(content.current?.getAnimations() ?? [])]
    if (!animations.length) {
      setPlaceholder(false)
      return
    }
    // Also retire the placeholder if visibility or motion preferences cancel its exit.
    let current = true
    const finish = () => { if (current) setPlaceholder(false) }
    void Promise.allSettled(animations.map(animation => animation.finished)).then(finish)
    return () => { current = false }
  }, [loading, placeholder, key])

  return <div className={styles.stage} data-page={page} aria-busy={loading}>
    {loading && <span role="status" className="sr-only">{t('正在读取工作区…')}</span>}
    {(loading || placeholder) && <div ref={layer} className={loading ? styles.pending : styles.leaving}>
      {page === 'dashboard' ? <DashboardSkeleton view={view} /> : <WorkspaceSkeleton page={page} />}
    </div>}
    {!loading && <div ref={content} className={placeholder ? styles.reveal : undefined}>{children}</div>}
  </div>
}
