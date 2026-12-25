'use client'

import { t, textForLocale } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Skeleton } from '@heroui/react/skeleton'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { View } from '@/lib/types'
import { readDashboardView, useDashboardKey } from './dashboard-preference'
import type { BoardView } from './dashboard-data'
import { PoolSkeleton } from '../pool/pool-skeleton'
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

// The static shell is visible before hydration and before a local profile is open.
// Keep it free of account-specific values and interactive controls.
export function DashboardStartup() {
  const locale = useLocale()
  return <main className={styles.startup} role="status">
    <span className="sr-only">{textForLocale(locale, '正在打开 Railmark…')}</span>
    <div className={styles.sidebar} aria-hidden="true">
      <div className={styles.sidebarHeader}>
        <Bar width="78px" height={15} />
      </div>
      <div className={styles.sidebarBody}>
        {[92, 46, 52, 50, 72, 80, 68, 74].map(w => <Bar key={w} width={w + '%'} />)}
      </div>
    </div>
    <div className={styles.canvas}>
      <div className={styles.canvasTop}><Bar width="8%" /><Bar width="12%" /></div>
      <DashboardSkeleton view="schedule" />
    </div>
  </main>
}

type Page = View | 'pool'

export function StaffingTableSkeleton() {
  return (
    <div className={styles.skeleton} role="status" aria-label={t('正在读取工作区…')} data-skeleton-view="staffing">
      <div className={styles.pillBar}>
        <Bar width="176px" height={28} />
        <Bar width="112px" height={28} />
        <Bar width="112px" height={28} />
        <Bar width="136px" height={28} />
      </div>
      <div className={styles.tableCard}>
        <div className={styles.tableHead}>
          <Bar width="48px" height={10} /><Bar width="40px" height={10} /><Bar width="96px" height={10} /><Bar width="60px" height={10} />
        </div>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className={styles.tableRow}>
            <span className={styles.memberBar}><Bar width="24px" height={24} /><Bar width="68px" height={12} /></span>
            <Bar width="64px" height={11} />
            <span className={styles.loadBar}><Bar width="84px" height={11} /><Bar width="68px" height={6} /><Bar width="32px" height={11} /></span>
            <Bar width="88px" height={22} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function ScopeMatrixSkeleton() {
  return (
    <div className={styles.skeleton} role="status" aria-label={t('正在读取工作区…')} data-skeleton-view="scope">
      <div className={styles.pillBar}>
        <Bar width="160px" height={28} />
        <Bar width="110px" height={28} />
      </div>
      <div className={styles.columns}>
        {[0, 1, 2].map(i => <PlaceholderCard key={i} heading />)}
      </div>
    </div>
  )
}

function VersionSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true" data-skeleton-view="version">
      <div className={styles.summaryBar}>
        <div><Bar width="54px" height={12} /><Bar width="54px" height={18} /><Bar width="68px" height={6} /><Bar width="180px" height={11} /></div>
        <Bar width="116px" height={24} />
      </div>
      <div className={styles.pillBar}>
        <Bar width="204px" height={28} />
        <Bar width="96px" height={28} />
        <Bar width="104px" height={28} />
        <Bar width="72px" height={28} />
        <Bar width="88px" height={28} />
      </div>
      {[0, 1].map(group => (
        <div key={group} className={styles.groupCard}>
          <div className={styles.groupHead}><Bar width="72px" height={12} /><Bar width="18px" height={18} /></div>
          {[62, 78, 54].map(w => (
            <div key={w} className={styles.groupRow}>
              <Bar width="52px" height={11} /><Bar width={w + '%'} height={13} /><Bar width="74px" height={11} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function WorkspaceSkeleton({ page }: { page: Page }) {
  if (page === 'pool') return <PoolSkeleton className={styles.skeleton} />
  if (page === 'version') return <VersionSkeleton />
  if (page === 'team-members') return <StaffingTableSkeleton />
  const split = page === 'projects' || page === 'project' || page === 'requirement' || page === 'team-squads'
  const cards = page === 'team-bots' || page === 'team-workflow'
  const rows = <div className={styles.entries}>
    {[68, 86, 54, 79, 63, 75].map(width => <div key={width}>
      <Bar width="16%" height={8} />
      <Bar width={width + '%'} height={12} />
      <Bar width="36%" height={8} />
    </div>)}
  </div>
  return <div className={styles.skeleton} aria-hidden="true" data-skeleton-view={page}>
    <div className={styles.pillBar}>
      <Bar width="180px" height={28} /><Bar width="96px" height={28} /><Bar width="96px" height={28} />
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
