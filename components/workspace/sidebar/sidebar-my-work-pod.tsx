'use client'

import { ArrowRight, UserCheck } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { TeamRole } from '@/lib/cloud/types'
import { Skeleton } from '@heroui/react/skeleton'
import { OverflowTip } from '@/components/ui/tip'
import { LoadingSwap } from '../shared/loading-swap'
import { actorInitials } from '../team/squad-actor-picker'
import type { MyWorkSummary } from './use-my-work-summary'
import styles from './sidebar-my-work-pod.module.scss'

const ROLE_LABELS: Record<TeamRole, () => string> = {
  owner: () => t('所有者'),
  admin: () => t('管理员'),
  member: () => t('成员'),
}

const GAUGE_TICKS = Array.from({ length: 16 }, (_, index) => index)

export function SidebarMyWorkPod({
  loading = false,
  summary,
  unread = 0,
  isActive,
  onClick,
}: {
  loading?: boolean
  summary: MyWorkSummary
  unread?: number
  isActive: boolean
  onClick: () => void
}) {
  const { myActor, waiting, myPendingHandoffs, pendingActionCount, myOpenReqs, totalPercent, overloaded } = summary
  const urgent = pendingActionCount > 0
  const calmEmpty = Boolean(myActor && !urgent && !myOpenReqs && totalPercent === 0)
  const dotTone = overloaded ? 'danger' : urgent ? 'warn' : myOpenReqs > 0 ? 'accent' : 'calm'
  const filledTicks = totalPercent <= 0
    ? 0
    : Math.min(16, Math.max(1, Math.round((Math.min(100, totalPercent) / 100) * 16)))

  const subtitle = !myActor
    ? t('绑定席位后可查看工作事项')
    : urgent
      ? [
          waiting > 0 ? t('协作确认 {0}', waiting) : '',
          myPendingHandoffs > 0 ? t('交接确认 {0}', myPendingHandoffs) : '',
        ].filter(Boolean).join(' · ')
      : [myActor.displayName, ROLE_LABELS[myActor.role ?? 'member']()].filter(Boolean).join(' · ')

  return <LoadingSwap loading={loading} fallback={
    <div className={styles.myWorkPodSkeleton} aria-hidden>
      <div className={styles.podSurface}>
        <div className={styles.podIdentity}>
          <Skeleton animationType="none" className={styles.podAvatar} />
          <div className={styles.podText} style={{ height: 30, justifyContent: 'space-around' }}>
            <Skeleton animationType="none" style={{ width: '46%', height: 11 }} />
            <Skeleton animationType="none" style={{ width: '72%', height: 9 }} />
          </div>
        </div>
        <div className={styles.chipGrid}>
          <Skeleton animationType="none" className={styles.metricChip} />
          <Skeleton animationType="none" className={styles.metricChip} />
        </div>
        <div className={styles.gaugeBar} style={{ height: 16 }}><Skeleton animationType="none" style={{ width: '100%', height: 7 }} /></div>
      </div>
    </div>
  }>
    <button
      type="button"
      className={styles.myWorkPod}
      aria-label={t('我的工作')}
      aria-description={unread ? t('收件箱，{0} 条未读', unread) : undefined}
      aria-current={isActive ? 'page' : undefined}
      data-active={isActive || undefined}
      data-urgent={urgent || undefined}
      data-overloaded={overloaded || undefined}
      onClick={onClick}
    >
      <span className={styles.podSurface}>
        <span className={styles.podRow}>
          <span className={styles.podIdentity}>
            <span className={styles.podAvatar} aria-hidden="true">
              {myActor ? actorInitials(myActor.displayName) : <UserCheck className="size-3.5" />}
              <i className={styles.podStatusDot} data-tone={dotTone} />
            </span>
            <span className={styles.podText}>
              <span className={styles.podTitle}>
                {t('我的工作')}
                {unread > 0 && <span className="ms-2 text-xs font-medium text-accent-soft-foreground tabular-nums">
                  {t('未读 {0}', unread)}
                </span>}
              </span>
              <OverflowTip as="span" className={styles.podSubtitle} side="right" text={subtitle} />
            </span>
          </span>
          <ArrowRight className={styles.podArrow} aria-hidden="true" />
        </span>

        {calmEmpty ? (
          <span className={styles.calmHint}>{t('暂无待办')}</span>
        ) : (
          <>
            <span className={styles.chipGrid}>
              <span className={styles.metricChip} data-tone={urgent ? 'urgent' : 'neutral'}>
                <span>{t('待处理')}</span>
                <strong className={styles.chipNum}>{pendingActionCount}</strong>
              </span>
              <span className={styles.metricChip} data-tone={myOpenReqs > 0 ? 'active' : 'neutral'}>
                <span>{t('进行中')}</span>
                <strong className={styles.chipNum}>{myOpenReqs}</strong>
              </span>
            </span>

            <span className={styles.gaugeBar}>
              <span className={styles.gaugeLabel}>{t('负荷')}</span>
              <span className={styles.gaugeRuler} aria-hidden="true">
                {GAUGE_TICKS.map(index => (
                  <i
                    key={index}
                    className={styles.gaugeTick}
                    data-major={index % 4 === 3 || undefined}
                    data-filled={index < filledTicks || undefined}
                    data-over={overloaded && index < filledTicks || undefined}
                  />
                ))}
              </span>
              <span className={styles.gaugeValue} data-over={overloaded || undefined}>{totalPercent}%</span>
            </span>
          </>
        )}
      </span>
    </button>
  </LoadingSwap>
}
