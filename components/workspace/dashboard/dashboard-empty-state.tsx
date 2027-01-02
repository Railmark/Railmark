'use client'

import { t } from '@/lib/i18n'
import { Check, Flag, Plus } from 'lucide-react'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { ClaudeGlyph } from '../team/bot-engine-glyphs'
import styles from './dashboard-empty.module.scss'

interface Props {
  projectCount: number
  onCreate: () => void
  onProjects: () => void
  onPickProject?: () => void
  onCreateRequirement?: () => void
  onRestoreOnboarding?: () => void
}

export function DashboardEmptyState({
  projectCount,
  onCreate,
  onProjects,
  onPickProject,
  onCreateRequirement,
  onRestoreOnboarding,
}: Props) {
  const uid = useId().replace(/:/g, '')
  const maskGradId = `rm-bp-fade-${uid}`
  const beamGradId = `rm-bp-beam-${uid}`
  const blurId = `rm-bp-glow-${uid}`

  return (
    <div className={styles.emptyWrap} data-dashboard-empty="true">
      <div className={styles.emptyState}>
        <h2>{t('还没有迭代版本')}</h2>
        <p>{t('创建首个版本规划发布日期，或先导入本地 Git 仓库与需求。')}</p>

        <div className={styles.blueprint} data-empty-blueprint="true" aria-hidden="true">
          {/* Left vertical timeline rail + glowing energy beam + traveling bead */}
          <svg className={styles.axisSvg} viewBox="0 0 28 156" fill="none">
            <defs>
              <linearGradient id={maskGradId} x1="0" y1="0" x2="0" y2="156" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="var(--bp-line)" stopOpacity="0.4" />
                <stop offset="16%" stopColor="var(--bp-line)" stopOpacity="1" />
                <stop offset="86%" stopColor="var(--bp-line)" stopOpacity="1" />
                <stop offset="100%" stopColor="var(--bp-line)" stopOpacity="0.2" />
              </linearGradient>
              <linearGradient id={beamGradId} x1="0" y1="26" x2="0" y2="130" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="var(--accent)" />
                <stop offset="56%" stopColor="var(--accent)" />
                <stop offset="100%" stopColor="var(--success)" />
              </linearGradient>
              <filter id={blurId} x="-200%" y="-20%" width="500%" height="140%">
                <feGaussianBlur stdDeviation="2.6" />
              </filter>
            </defs>
            <line
              x1="14"
              y1="10"
              x2="14"
              y2="146"
              stroke={`url(#${maskGradId})`}
              strokeWidth="1.5"
              strokeDasharray="3 4"
            />
            <line
              className={styles.energyGlow}
              x1="14"
              y1="26"
              x2="14"
              y2="130"
              stroke={`url(#${beamGradId})`}
              strokeWidth="5.5"
              strokeLinecap="round"
              filter={`url(#${blurId})`}
              pathLength="100"
            />
            <line
              className={styles.energyBeam}
              x1="14"
              y1="26"
              x2="14"
              y2="130"
              stroke={`url(#${beamGradId})`}
              strokeWidth="2.2"
              strokeLinecap="round"
              pathLength="100"
            />
            <circle className={styles.beamBead} cx="14" cy="26" r="3" fill="var(--surface-canvas)" stroke="var(--accent)" strokeWidth="1.5" />
          </svg>

          {/* Act 1: Kickoff / v1.0.0 */}
          <div className={styles.row} data-stage="1">
            <span className={styles.date}>Kickoff</span>
            <span className={styles.nodeSlot}>
              <span className={styles.ripple} />
              <span className={styles.nodeDot} />
            </span>
            <div className={styles.card}>
              <span className={styles.shimmer} />
              <div className={styles.cardText}>
                <strong className={styles.verTag}>v1.0.0</strong>
                <span className={styles.cardLabel}>{t('设定发布日期')}</span>
              </div>
              <div className={styles.actOneRight}>
                <span className={styles.meterTrack}><span className={styles.meterFill} style={{ ['--i' as string]: 0 }} /></span>
                <span className={styles.meterTrack}><span className={styles.meterFill} style={{ ['--i' as string]: 1 }} /></span>
                <span className={styles.meterTrack}><span className={styles.meterFill} style={{ ['--i' as string]: 2 }} /></span>
                <span className={styles.meterTrack}><span className={styles.meterFill} style={{ ['--i' as string]: 3 }} /></span>
                <span className={styles.readyOrb} />
              </div>
            </div>
          </div>

          {/* Act 2: 01/28 / Issues & Git Branch */}
          <div className={styles.row} data-stage="2">
            <span className={styles.date}>01/28</span>
            <span className={styles.nodeSlot}>
              <span className={styles.ripple} />
              <span className={styles.nodeDot} />
            </span>
            <div className={`${styles.card} ${styles.cardMid}`}>
              <span className={styles.shimmer} />
              <div className={styles.cardText}>
                <span className={styles.cardLabel}>{t('关联需求与 Git 分支')}</span>
              </div>
              <div className={styles.actTwoRight}>
                <svg className={styles.gitSvg} viewBox="0 0 72 22" fill="none">
                  <line x1="4" y1="15" x2="68" y2="15" stroke="var(--bp-bar)" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
                  <path
                    className={styles.gitBranchGlow}
                    d="M14 15 C 22 15, 22 6, 32 6 L 46 6 C 54 6, 54 15, 62 15"
                    stroke="var(--accent)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    pathLength="100"
                  />
                  <path
                    className={styles.gitBranch}
                    d="M14 15 C 22 15, 22 6, 32 6 L 46 6 C 54 6, 54 15, 62 15"
                    stroke="var(--accent)"
                    strokeWidth="1.85"
                    strokeLinecap="round"
                    pathLength="100"
                  />
                  <circle cx="14" cy="15" r="2.4" fill="var(--bp-bar)" />
                  <circle className={styles.gitNode} cx="39" cy="6" r="2.6" fill="var(--accent)" />
                  <circle className={styles.gitMergeRing} cx="62" cy="15" r="5" fill="none" stroke="var(--accent)" strokeWidth="1.25" />
                  <circle className={styles.gitMerge} cx="62" cy="15" r="3" fill="var(--accent)" />
                </svg>
                <span className={styles.branchPill}><span className={styles.branchFill} /></span>
              </div>
            </div>
          </div>

          {/* Act 3: Release / AI Delivery & Archive */}
          <div className={styles.row} data-stage="3">
            <span className={styles.date}>Release</span>
            <span className={styles.nodeSlot}>
              <span className={styles.flagGlow} />
              <span className={styles.flagNode}>
                <Flag size={10} strokeWidth={2.2} />
              </span>
            </span>
            <div className={`${styles.card} ${styles.cardEnd}`}>
              <span className={`${styles.shimmer} ${styles.shimmerSuccess}`} />
              <div className={styles.cardText}>
                <span className={styles.cardLabel}>{t('AI 交付与验收归档')}</span>
              </div>
              <span className={styles.readyBadge}>
                <Check size={11} strokeWidth={2.6} />
                <span>{t('已归档')}</span>
              </span>
            </div>
          </div>
        </div>

        <div className={styles.actions}>
          <Button type="button" onClick={onCreate}>
            <Plus size={14} aria-hidden />
            {t('新建首个版本')}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={projectCount ? onProjects : onPickProject ?? onProjects}
          >
            {projectCount ? t('查看本地项目 ({0})', projectCount) : t('导入 Git 仓库')}
          </Button>
          {onCreateRequirement && (
            <Button type="button" variant="secondary" className={styles.aiBtn} onClick={onCreateRequirement}>
              <ClaudeGlyph className="size-3.5" />
              {t('AI 拆解需求')}
            </Button>
          )}
        </div>
        {onRestoreOnboarding && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="mt-3 rounded-full text-muted"
            onClick={onRestoreOnboarding}
          >
            {t('重新显示新手引导')}
          </Button>
        )}
      </div>
    </div>
  )
}
