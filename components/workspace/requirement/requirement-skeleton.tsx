'use client'

import { Skeleton } from '@heroui/react/skeleton'
import { useLayoutEffect, useState, type CSSProperties } from 'react'
import { usePageArchetype } from '@/lib/page-archetype'
import layout from './requirement-detail.module.scss'
import railStyles from './requirement-detail-rails.module.scss'
import styles from './requirement-skeleton.module.scss'

function Bar({ width, height = 11 }: { width: string, height?: number }) {
  return <Skeleton animationType="none" style={{ width, height, borderRadius: 6 }} />
}

export function RequirementSkeleton() {
  const island = usePageArchetype('requirement') === 'island'
  const [hidden, setHidden] = useState(false)
  useLayoutEffect(() => {
    try {
      setHidden(JSON.parse(localStorage.getItem('railmark.requirement-detail-rails.v1') ?? 'null')?.right === true)
    } catch { /* Use the initial expanded rail. */ }
  }, [])
  const railSkeleton = (
    <div className={`${railStyles.propertiesFrame} ${styles.railSkeleton}`} data-island={island}>
      <div className={railStyles.sideInner}>
        <div className={railStyles.propsScroll}>
          <div className={island ? railStyles.insetCard : undefined}>
            <div className={styles.toolbar}><Bar width="42%" /><Bar width="22%" /></div>
            {[54, 72, 62, 42, 65, 58, 39, 52].map(w => (
              <div className={styles.property} key={w}><Bar width="56%" /><Bar width={w + '%'} /></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
  return (
    <div className={styles.root} data-skeleton-view="requirement" aria-hidden>
      <div className={layout.layout} data-island={island} data-queue-expanded="false"
        data-properties-expanded={island || !hidden} style={{ '--queue-track': '0px' } as CSSProperties}>
        <div className={layout.detail}>
          <div className={layout.detailHeaderSlot}>
            <div className={layout.detailTopBar}><Bar width="20%" /><Bar width="16%" /></div>
          </div>
          <div className={layout.studioBody}>
            <div className={layout.mainScroll}>
              <div className={layout.mainViewport}>
                <div className={styles.article}>
                  <Bar width="62%" height={21} />
                  <Bar width="40%" height={24} />
                  {[94, 76, 85, 42].map(w => <Bar key={w} width={w + '%'} />)}
                  <hr /><Bar width="18%" height={14} /><Bar width="70%" />
                </div>
              </div>
            </div>
            {island && railSkeleton}
          </div>
        </div>
        {!island && railSkeleton}
      </div>
    </div>
  )
}
