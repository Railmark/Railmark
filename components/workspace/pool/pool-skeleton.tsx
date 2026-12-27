'use client'

import { Skeleton } from '@heroui/react/skeleton'
import { usePageArchetype } from '@/lib/page-archetype'
import { ListDetailSplit, useListPane } from '../shared/list-detail-split'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import board from '../dashboard/dashboard.module.scss'
import r3 from './pool-r3.module.scss'
import { cn } from '@/lib/utils'
import reader from './pool-reader.module.scss'
import styles from './pool-skeleton.module.scss'
import pool from './pool.module.scss'

function Bar({ width, height = 10, strong = false, className }: {
  width: string, height?: number, strong?: boolean, className?: string
}) {
  return <Skeleton animationType="none" className={cn(strong ? styles.barStrong : styles.bar, className)} style={{ width, height }} />
}

function Tickets({ widths, first = false }: { widths: number[], first?: boolean }) {
  return <>
    <div className={styles.groupHeader}><Bar width="48px" /><Bar width="14px" height={9} /></div>
    {widths.map((width, index) => <div className={styles.ticketRow} data-active={first && !index || undefined} key={index}>
      <div className={styles.ticketMeta}>
        <Skeleton animationType="none" className={styles.circle} style={{ width: 13, height: 13 }} />
        <Bar width={width + '%'} height={12} strong />
        <Bar width="14px" height={12} className={styles.pushEnd} />
      </div>
      <div className={styles.ticketMeta}>
        <Bar width="12px" height={12} className="ms-5" />
        <Bar width="38px" height={9} />
        <Bar width="28px" height={9} />
        <Bar width="38px" height={9} className={styles.pushEnd} />
      </div>
    </div>)}
  </>
}

// Portals are outside the retiring layer. Unmount them as soon as the real toolbar takes over.
export function PoolSkeletonHeader() {
  if (!useHasWorkspaceHeader()) return null
  return <WorkspaceHeaderSlot tabs={<div className={styles.tabs} aria-hidden inert>
    <Bar width="40%" height={22} strong /><Bar width="19%" /><Bar width="26%" />
  </div>} actions={<div className={styles.actions} aria-hidden inert>
    <Bar width="45%" height={28} /><Bar width="51%" height={28} strong />
  </div>} />
}

export function PoolSkeleton({ className }: { className?: string }) {
  const hasHeader = useHasWorkspaceHeader()
  const pane = useListPane('pool', true)
  const island = usePageArchetype('pool') === 'island'
  const queue = (
    <div className={cn(styles.queuePane, !island && pool.queueColumn)}>
      <div className={styles.queueHeader}>
        <span className={styles.searchField}>
          <Skeleton animationType="none" className={styles.circle} style={{ width: 12, height: 12 }} />
          <Bar width="45%" height={8} />
          <Bar width="13px" height={12} className={styles.pushEnd} />
        </span>
        <div className={styles.headerIcons}>
          <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
          <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
        </div>
      </div>
      <div className={styles.typeFilter}>
        <Bar width="58px" /><Bar width="62px" /><Bar width="40px" className={styles.pushEnd} />
      </div>
      <div className={styles.queueList}>
        <Tickets first widths={[54, 58, 49, 64, 48, 56]} />
        <Tickets widths={[59, 56, 66, 48, 63]} />
      </div>
    </div>
  )
  const detail = (
    <div className={reader.panel} data-island={island}>
      <div className={reader.header}>
        <Bar width="48px" height={12} strong />
        <Bar width="14px" height={14} />
        {!island && <span className={reader.crumb}><Bar width="56px" /><Bar width="48px" /></span>}
        <div className={reader.actions}>
          <Bar width="20px" height={14} />
          <Bar width="44px" /><Bar width="44px" /><Bar width="48px" />
        </div>
      </div>
      <div className={cn(reader.viewport, 'overflow-hidden')}>
        <div className={reader.paper}>
          <div className={styles.titleWrap}><Bar width="44%" height={22} strong /></div>
          {!island && <div className={styles.propsRow}>
            {[68, 78, 64, 96, 90].map((width, index) => (
              <span key={width} className={styles.chipShell} data-accent={index === 4 || undefined}>
                <Bar width={width - 22 + 'px'} height={9} />
              </span>
            ))}
          </div>}
          <div className={styles.stage}>
            <Bar width="18px" height={18} />
            <div className="grid min-w-0 flex-1 gap-2"><Bar width="45%" height={12} strong /><Bar width="64%" /></div>
            <Skeleton animationType="none" className={styles.ctaPill} style={{ width: 92 }} />
          </div>
          {[['78%', '42%'], ['90%'], ['68%'], ['76%']].map((lines, index) => (
            <div className={styles.paragraph} key={index}>
              <Bar width="70px" height={13} strong />
              {lines.map(width => <Bar key={width} width={width} height={11} />)}
            </div>
          ))}
          <div className={reader.section}>
            <div className={styles.ticketMeta}><Bar width="68px" height={13} strong /><Bar width="44px" className={styles.pushEnd} /></div>
            <div className={styles.subTask}><Bar width="15px" height={15} /><Bar width="42%" /><Bar width="40px" className={styles.pushEnd} /></div>
          </div>
          <div className={reader.section}>
            <div className={styles.ticketMeta}><Bar width="96px" height={13} strong /><Bar width="44px" className={styles.pushEnd} /></div>
            <div className={styles.subTask}><Bar width="110px" height={24} /><Bar width="92px" height={24} /></div>
          </div>
          <div className={reader.section}>
            <div className={styles.ticketMeta}><Bar width="15px" height={15} /><Bar width="74px" height={13} strong /></div>
            <div className={styles.comment}><Bar width="48%" /><Bar width="52px" height={22} className={styles.pushEnd} /></div>
          </div>
        </div>
      </div>
    </div>
  )
  return <div className={cn(className, styles.root)} aria-hidden inert data-skeleton-view="pool">
    {!hasHeader && <div className={board.tools}>
      <div className={board.tabs} style={{ height: 39 }}><Bar width="65px" /><Bar width="70px" /><Bar width="40px" /></div>
      <div className="ms-auto flex gap-2"><Bar width="62px" height={28} /><Bar width="78px" height={28} /></div>
    </div>}
    {island ? <div className={r3.r3Container}>
      <div className={r3.r3Shell} data-reading="false">
        <div className={r3.r3Queue}>{queue}</div>
        <div className={r3.r3Tray}>
          <div className={r3.r3Card}>
            <div className={r3.r3Main}>{detail}</div>
            <div className={r3.r3Rail}>
              <div className={r3.r3RailBody}>
                <Bar width="45px" />
                {[48, 76, 54, 62, 80, 46].map(w => <div className={r3.r3Kv} key={w}>
                  <Bar width="28%" /><Bar width={w + 'px'} />
                </div>)}
                <Bar width="64px" height={13} strong />
                <Bar width="92%" height={30} /><Bar width="84%" height={30} />
                <Skeleton animationType="none" className={styles.ctaPill} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div> : <div className={pool.splitStage}>
      <ListDetailSplit pane={pane} seamless mobileDetail={false} list={queue}>{detail}</ListDetailSplit>
    </div>}
  </div>
}
