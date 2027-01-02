import { ArrowUpRight, GitBranchPlus } from 'lucide-react'
import { t } from '@/lib/i18n'
import type { Version } from '@/lib/mygo'
import { Meter } from '../dashboard/dashboard-parts'
import { OverflowTip } from '@/components/ui/tip'
import { matrixSchedule } from './project-matrix-data'
import styles from './project-version-strip.module.scss'

export interface ProjectVersionSummary {
  version: Version
  done: number
  total: number
  missing: number
}

interface Props {
  versions: ProjectVersionSummary[]
  selectedVersionId?: number
  onSelectVersion?: (versionId?: number) => void
  onVersion?: (id: number) => void
}

export function ProjectVersionStrip({ versions, selectedVersionId, onSelectVersion, onVersion }: Props) {
  if (!versions.length) return null
  const activeId = selectedVersionId && versions.some(v => v.version.id === selectedVersionId) ? selectedVersionId : undefined

  return (
    <div className={styles.strip} role="region" aria-label={t('参与版本与交付进度')}>
      <div className={styles.stripHead}>
        <div className={styles.stripTitleGroup}>
          <span className={styles.stripTitle}>{t('参与版本')}</span>
          <span className={styles.stripCount}>{t('{0} 个进行中', versions.length)}</span>
        </div>
        {onSelectVersion && (
          <button
            type="button"
            className={styles.allPill}
            aria-pressed={!activeId}
            onClick={() => onSelectVersion(undefined)}
          >
            {t('全部版本')} · {versions.length}
          </button>
        )}
      </div>
      <div className={styles.grid}>
        {versions.map(({ version, done, total, missing }) => {
          const selected = activeId === version.id
          const schedule = matrixSchedule(version)
          const late = version.health === 'off_track'
          const complete = total > 0 && done === total
          return (
            <div key={version.id} className={styles.card} data-active={selected || undefined} data-complete={complete || undefined}>
              <button
                type="button"
                className={styles.cardMain}
                data-has-jump={onVersion ? 'true' : undefined}
                aria-pressed={selected}
                onClick={() => onSelectVersion?.(selected ? undefined : version.id)}
              >
                <span className={styles.cardTop}>
                  <OverflowTip as="strong" className="truncate">{version.name}</OverflowTip>
                  <span className={styles.stat}>{done}/{total}</span>
                </span>
                <span className={styles.meterWrap} aria-hidden>
                  <Meter done={done} total={total} />
                </span>
                <span className={styles.cardMeta}>
                  <span className={late ? styles.late : styles.schedule}>{schedule}</span>
                  {missing > 0 ? (
                    <span className={styles.warn}>
                      <GitBranchPlus size={11} aria-hidden />
                      {t('{0} 条未绑分支', missing)}
                    </span>
                  ) : (
                    <span className={styles.ready}>{t('分支已齐')}</span>
                  )}
                </span>
              </button>
              {onVersion && (
                <button
                  type="button"
                  id={`project-version-link-${version.id}`}
                  className={styles.jumpBtn}
                  aria-label={t('查看 {0} 版本看板', version.name)}
                  onClick={() => onVersion(version.id)}
                >
                  <span>{t('看板')}</span>
                  <ArrowUpRight size={11} aria-hidden />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
