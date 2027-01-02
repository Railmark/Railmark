'use client'

import { t } from '@/lib/i18n'
import { ListFilter, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { DirectionDot } from '../shared/direction-badge'
import { directionTitle, statuses, type HealthFilter } from './dashboard-data'
import styles from './dashboard-filter.module.scss'

interface Props {
  direction: string
  status: HealthFilter
  directions: string[]
  counts: Record<HealthFilter, number>
  onDirection: (name: string) => void
  onStatus: (status: HealthFilter) => void
  onReset: () => void
  onCreateDirection?: () => void
}

export function DashboardFilterPopover({
  direction,
  status,
  directions,
  counts,
  onDirection,
  onStatus,
  onReset,
  onCreateDirection,
}: Props) {
  const [open, setOpen] = useState(false)
  const activeCount = (direction ? 1 : 0) + (status !== 'all' ? 1 : 0)
  const ariaLabel = activeCount > 0 ? t('筛选（已启用 {0} 项）', activeCount) : t('筛选')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className={styles.trigger}
          data-active={activeCount > 0}
          aria-label={ariaLabel}
          data-filter-trigger="compact"
        >
          <ListFilter size={13} aria-hidden />
          <span className={styles.label}>{t('筛选')}</span>
          <span className={styles.countSlot} data-empty={activeCount === 0} aria-hidden="true">
            {activeCount > 0 ? activeCount : ''}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" sideOffset={8} collisionPadding={12} className={styles.popover}>
        <div className={styles.panel}>
          <div className={styles.head}>
            <PopoverTitle>{t('筛选条件')}</PopoverTitle>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className={styles.resetBtn}
              disabled={activeCount === 0}
              onClick={onReset}
            >
              {t('重置筛选')}
            </Button>
          </div>

          <div className={styles.group} role="group" aria-label={t('按业务线筛选')}>
            <span className={styles.groupLabel}>{t('业务线')}</span>
            <div className={styles.bizChips}>
              <button
                type="button"
                className={styles.chip}
                aria-pressed={!direction}
                onClick={() => { if (direction) onDirection(direction) }}
              >
                {t('全部业务')}
              </button>
              {directions.map(name => {
                const selected = direction === name
                return (
                  <button
                    key={name}
                    type="button"
                    className={styles.chip}
                    aria-pressed={selected}
                    onClick={() => onDirection(name)}
                  >
                    <DirectionDot direction={name} className="size-1.5" />
                    <span className="truncate">{directionTitle(name)}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className={styles.group} role="group" aria-label={t('按版本健康筛选')}>
            <span className={styles.groupLabel}>{t('版本健康状态')}</span>
            <div className={styles.chips}>
              {(Object.keys(statuses) as HealthFilter[]).map(key => (
                <button
                  key={key}
                  type="button"
                  className={styles.chip}
                  aria-pressed={status === key}
                  onClick={() => onStatus(key)}
                >
                  <span>{statuses[key]}</span>
                  <span className={styles.chipCount}>{counts[key]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.foot}>
            <span>{activeCount > 0 ? t('已启用 {0} 项筛选', activeCount) : t('当前无筛选条件')}</span>
            {onCreateDirection ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className={styles.resetBtn}
                onClick={() => {
                  setOpen(false)
                  onCreateDirection()
                }}
              >
                <Plus size={12} aria-hidden />
                {t('新建业务线')}
              </Button>
            ) : (
              <span>{t('{0} 个版本', counts.all)}</span>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
