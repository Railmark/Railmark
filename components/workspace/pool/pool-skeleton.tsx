'use client'

import { Skeleton } from '@heroui/react/skeleton'
import { useLayoutEffect, useState, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import styles from './pool-skeleton.module.scss'

const POOL_PANE_STORAGE_KEY = 'railmark.list-pane.v1.pool'

const UNSCHEDULED_ROWS = [
  { keyW: '38px', lineW: '48px', titleW: '62%', nameW: '28px', dateW: '48px', active: true },
  { keyW: '38px', lineW: '48px', titleW: '68%', nameW: '28px', dateW: '48px', active: false },
  { keyW: '40px', lineW: '48px', titleW: '56%', nameW: '28px', dateW: '48px', active: false },
] as const

const SCHEDULED_ROWS = [
  { keyW: '34px', lineW: '48px', titleW: '74%', nameW: '28px', verW: '24px', dateW: '38px' },
  { keyW: '36px', lineW: '48px', titleW: '66%', nameW: '28px', verW: '24px', dateW: '38px' },
  { keyW: '34px', lineW: '48px', titleW: '60%', nameW: '28px', verW: '24px', dateW: '38px' },
  { keyW: '36px', lineW: '48px', titleW: '70%', nameW: '28px', verW: '24px', dateW: '38px' },
] as const

const PROP_CHIPS = [
  { dot: 10, primary: '36px' },
  { dot: 14, primary: '28px' },
  { dot: 9, primary: '18px' },
  { label: '28px', primary: '46px' },
  { label: '36px', primary: '32px', accent: true },
] as const

function Bar({ width, height = 10, strong = false, className }: {
  width: string, height?: number, strong?: boolean, className?: string
}) {
  return <Skeleton animationType="none" className={cn(strong ? styles.barStrong : styles.bar, className)} style={{ width, height }} />
}

function TicketSkeleton({ keyW, lineW, titleW, nameW, verW, dateW, active }: {
  keyW: string, lineW: string, titleW: string, nameW: string, verW?: string, dateW: string, active?: boolean
}) {
  return (
    <div className={styles.ticketRow} data-active={active || undefined}>
      <div className={styles.ticketMeta}>
        <Bar width={keyW} height={9} />
        <Skeleton animationType="none" className={styles.circle} style={{ width: 6, height: 6 }} />
        <Bar width={lineW} height={9} />
        <Bar width="24px" height={9} className={styles.pushEnd} />
      </div>
      <Bar width={titleW} height={13} strong />
      <div className={styles.ticketMeta}>
        <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
        <Bar width={nameW} height={9} />
        {verW && <Bar width={verW} height={9} />}
        <Bar width={dateW} height={9} className={styles.pushEnd} />
      </div>
    </div>
  )
}

export function PoolSkeleton({ className }: { className?: string }) {
  const [savedWidth, setSavedWidth] = useState<number>()

  useLayoutEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(POOL_PANE_STORAGE_KEY) ?? 'null')
      if (Number.isFinite(raw?.width) && raw.width > 0) {
        setSavedWidth(Math.max(272, Math.min(560, Math.round(raw.width))))
      }
    } catch { /* Fall back to default ListDetailSplit ratio. */ }
  }, [])

  const rootStyle = savedWidth ? ({ '--pool-list-w': `${savedWidth}px` } as CSSProperties) : undefined

  return (
    <div className={cn(className, styles.root)} style={rootStyle} aria-hidden="true" data-skeleton-view="pool">
      <div className={styles.workbench}>
        <div className={styles.queuePane}>
          <div className={styles.queueHeader}>
            <span className={styles.searchBtn}>
              <Skeleton animationType="none" className={styles.circle} style={{ width: 11, height: 11 }} />
            </span>
            <span className={styles.filterChip}><Bar width="34px" height={8} /></span>
            <span className={styles.filterChip}><Bar width="44px" height={8} /></span>
            <div className={styles.headerIcons}>
              <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
              <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
              <Skeleton animationType="none" className={styles.circle} style={{ width: 15, height: 15 }} />
            </div>
          </div>
          <div className={styles.queueList}>
            <div className={styles.groupHeader}><Bar width="48px" height={10} /><Bar width="14px" height={9} /></div>
            {UNSCHEDULED_ROWS.map((row, idx) => <TicketSkeleton key={`u-${idx}`} {...row} />)}
            <div className={styles.groupHeader}><Bar width="48px" height={10} /><Bar width="18px" height={9} /></div>
            {SCHEDULED_ROWS.map((row, idx) => <TicketSkeleton key={`s-${idx}`} {...row} />)}
          </div>
        </div>

        <div className={styles.detailPane}>
          <div className={styles.detailHeader}>
            <Bar width="48px" height={12} strong />
            <Bar width="14px" height={14} />
            <div className={styles.detailHeaderRight}>
              <span className={styles.stepperPill}><Bar width="38px" height={9} /></span>
              <span className={styles.headerDivider} />
              <Bar width="58px" height={12} />
            </div>
          </div>

          <div className={styles.detailBody}>
            <div className={styles.titleWrap}><Bar width="34%" height={22} strong /></div>

            <div className={styles.propsRow}>
              {PROP_CHIPS.map((chip, idx) => (
                <span key={idx} className={styles.chipShell} data-accent={'accent' in chip || undefined}>
                  {'dot' in chip && <Skeleton animationType="none" className={styles.circle} style={{ width: chip.dot, height: chip.dot }} />}
                  {'label' in chip && <Bar width={chip.label} height={8} />}
                  <Bar width={chip.primary} height={9} strong />
                </span>
              ))}
              <span className={styles.inlineMeta}>
                <Skeleton animationType="none" className={styles.circle} style={{ width: 6, height: 6 }} />
                <Bar width="52px" height={10} /><Bar width="46px" height={10} /><Bar width="78px" height={10} />
              </span>
            </div>

            <div className={styles.notesGrid}>
              <div className={styles.noteCard}>
                <Bar width="50px" height={10} /><Bar width="68%" height={11} /><Bar width="44%" height={11} />
              </div>
              <div className={styles.noteCard}>
                <Bar width="50px" height={10} /><Bar width="74%" height={11} /><Bar width="50%" height={11} />
              </div>
            </div>

            <div className={styles.planCard}>
              <div className={styles.planTop}>
                <Bar width="58px" height={13} strong />
                <span className={styles.planTopMeta}>
                  <Bar width="32px" height={10} /><Bar width="50px" height={10} /><Bar width="84px" height={10} />
                </span>
              </div>

              <div className={styles.planGrid}>
                <Bar width="46px" height={9} />
                <Bar width="46px" height={9} />
                <div className={styles.planTicks}>
                  <Bar width="42px" height={9} /><Bar width="42px" height={9} /><Bar width="42px" height={9} />
                </div>
              </div>

              <div className={styles.planRow} data-selected="true">
                <span className={styles.versionCell}>
                  <span className={styles.radioRing} data-checked="true" /><Bar width="86px" height={12} strong />
                </span>
                <Bar width="70px" height={10} />
                <div className={styles.ganttTrack}>
                  <Skeleton animationType="none" className={styles.ganttBar} data-selected="true" style={{ left: '0%', width: '48%' }} />
                </div>
              </div>

              <div className={styles.planRow}>
                <span className={styles.versionCell}>
                  <span className={styles.radioRing} /><Bar width="82px" height={12} />
                </span>
                <Bar width="70px" height={10} />
                <div className={styles.ganttTrack}>
                  <Skeleton animationType="none" className={styles.ganttBar} style={{ left: '52%', width: '44%' }} />
                </div>
              </div>

              <div className={styles.planLegend}>
                <Bar width="112px" height={9} />
                <span className={cn(styles.legendGroup, styles.pushEnd)}>
                  <span className={styles.legendItem}><Bar width="18px" height={6} /><Bar width="38px" height={9} /></span>
                  <span className={styles.legendItem}><Skeleton animationType="none" className={styles.circle} style={{ width: 8, height: 8 }} /><Bar width="30px" height={9} /></span>
                  <span className={styles.legendItem}><Skeleton animationType="none" className={styles.circle} style={{ width: 8, height: 8 }} /><Bar width="44px" height={9} /></span>
                </span>
              </div>
            </div>
          </div>

          <div className={styles.detailFooter}>
            <Bar width="76px" height={11} />
            <Bar width="56px" height={12} className={styles.pushEnd} />
            <Skeleton animationType="none" className={styles.ctaPill} style={{ width: 124 }} />
          </div>
        </div>
      </div>
    </div>
  )
}
