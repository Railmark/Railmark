'use client'

import { t, textForLocale } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Skeleton } from '@heroui/react/skeleton'
import { useLayoutEffect, useState, type ReactNode } from 'react'
import type { View } from '@/lib/types'
import { readDashboardView, useDashboardKey } from './dashboard-preference'
import type { BoardView } from './dashboard-data'
import { LoadingSwap } from '../shared/loading-swap'
import { CollabSkeleton } from '../collab/collab-skeleton'
import { ProjectSkeleton } from '../project/project-skeleton'
import { TeamSkeleton } from '../team/team-skeleton'
import { RequirementSkeleton } from '../requirement/requirement-skeleton'
import { useHasWideWorkspaceHeader, useHasWorkspaceHeader } from '../shell/workspace-header-layout'
import board from './dashboard.module.scss'
import stream from './dashboard-stream.module.scss'
import { PoolSkeleton, PoolSkeletonHeader } from '../pool/pool-skeleton'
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

function DashboardSkeleton({ view, startup }: { view: BoardView, startup?: boolean }) {
  const header = useHasWorkspaceHeader()
  const wide = useHasWideWorkspaceHeader()
  return <div className={styles.skeleton} aria-hidden="true" data-skeleton-view={view}>
    {!startup && !wide && <div className={board.tools}>
      {!header && <div className={board.tabs} style={{ height: 39 }}><Bar width="60px" /><Bar width="60px" /><Bar width="60px" /></div>}
      <div className="flex gap-2"><Bar width="110px" height={28} /><Bar width="90px" height={28} /><Bar width="74px" height={28} /></div>
    </div>}
    <div className={styles.line}><Bar width="15%" /><Bar width="8%" /></div>
    <div className={styles.risk}><PlaceholderCard heading /><PlaceholderCard heading /></div>
    <div className={styles.line}><Bar width="17%" height={13} /><Bar width="13%" /></div>
    {view === 'business' ? <div className={styles.columns}>
      {[0, 1, 2].map(i => <div key={i}><Bar width="100%" height={36} /><PlaceholderCard /><PlaceholderCard /></div>)}
    </div> : view === 'list' ? <div className={stream.layout}><div className={styles.list}>
      {[0, 1, 2, 3, 4].map(i => <div key={i}>
        <Bar width="14%" /><Bar width="35%" height={14} /><Bar width="17%" />
      </div>)}
    </div><PlaceholderCard /></div> : <div className={styles.chart}>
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
      <DashboardSkeleton startup view="schedule" />
    </div>
  </main>
}

type Page = View | 'pool'

export function ScopeMatrixSkeleton() {
  return (
    <div className={styles.skeleton} role="status" aria-label={t('正在读取工作区…')} data-skeleton-view="scope">
      <div className={styles.pillBar}>
        <Bar width="160px" height={28} />
        <Bar width="110px" height={28} />
      </div>
      <div className={styles.tableCard}>
        {[0, 1, 2, 3, 4].map(i => <div className={styles.matrixRow} key={i}>
          <Bar width="55%" /><Bar width="72%" /><Bar width="65%" /><Bar width="55%" />
        </div>)}
      </div>
    </div>
  )
}

function VersionSkeleton({ page }: { page: 'version' | 'direction' }) {
  return (
    <div className={styles.skeleton} aria-hidden="true" data-skeleton-view={page}>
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

function WorkspaceSkeleton({ page, view }: { page: Page, view: BoardView }) {
  switch (page) {
    case 'dashboard': return <DashboardSkeleton view={view} />
    case 'pool': return <PoolSkeleton />
    case 'version':
    case 'direction': return <VersionSkeleton page={page} />
    case 'requirement': return <RequirementSkeleton />
    case 'collab': return <CollabSkeleton />
    case 'project':
    case 'projects':
    case 'my-work': return <ProjectSkeleton page={page} />
    default: return <TeamSkeleton page={page} />
  }
}

export function DashboardLoading({ loading, children, page = 'dashboard' }: {
  loading: boolean, children: ReactNode, page?: Page
}) {
  const key = useDashboardKey()
  const [view, setView] = useState(() => readDashboardView(key))
  useLayoutEffect(() => {
    if (loading && page === 'dashboard') setView(readDashboardView(key))
  }, [loading, key, page])

  return <>
    {loading && page === 'pool' && <PoolSkeletonHeader />}
    <LoadingSwap loading={loading} page={page} label={t('正在读取工作区…')}
      className={styles.stage} fallback={<WorkspaceSkeleton page={page} view={view} />}>
      {children}
    </LoadingSwap>
  </>
}
