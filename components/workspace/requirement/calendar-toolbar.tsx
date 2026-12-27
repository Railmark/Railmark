'use client'

import { appLocale, t } from '@/lib/i18n'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Flag, PanelRightClose, PanelRightOpen, Plus } from 'lucide-react'
import { formatCalendarHeading, type CalendarMode } from '@/lib/calendar-time'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Toggle } from '@/components/ui/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import styles from './calendar-toolbar.module.scss'

interface CalendarToolbarProps {
  mode: CalendarMode
  activeDate: string
  mobile: boolean
  hasVersionWindow: boolean
  windowStart: string
  windowEnd: string
  focusWindow: boolean
  dockOpen: boolean
  unscheduledCount: number
  onStep: (delta: number) => void
  onModeChange: (next: CalendarMode) => void
  onFocusWindowChange: (next: boolean) => void
  onToggleDock: () => void
  onCreateDay?: (day: string) => void
}

export function CalendarToolbar({
  mode,
  activeDate,
  mobile,
  hasVersionWindow,
  windowStart,
  windowEnd,
  focusWindow,
  dockOpen,
  unscheduledCount,
  onStep,
  onModeChange,
  onFocusWindowChange,
  onToggleDock,
  onCreateDay,
}: CalendarToolbarProps) {
  const { primary, secondary } = formatCalendarHeading(mode, activeDate, w => t('第 {0} 周', w), appLocale)
  const sprintDay = hasVersionWindow && activeDate >= windowStart && activeDate <= windowEnd
    ? differenceInCalendarDays(parseISO(activeDate), parseISO(windowStart)) + 1
    : 0
  const prevLabel = mode === 'day' ? t('上一天') : mode === 'week' ? t('上一周') : t('上一月')
  const nextLabel = mode === 'day' ? t('下一天') : mode === 'week' ? t('下一周') : t('下一月')

  return (
    <div className={mobile ? 'flex flex-wrap items-center justify-between gap-2' : styles.calendarToolbar}>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('日历翻页')} className="inline-flex items-center overflow-hidden rounded-full border border-border bg-surface divide-x divide-separator">
          <Button type="button" size="xs" variant="ghost" className="h-7 rounded-none px-2" aria-label={prevLabel} onClick={() => onStep(-1)}>
            <ChevronLeft aria-hidden="true" className="size-3.5" />
          </Button>
          <Button type="button" size="xs" variant="ghost" className="h-7 rounded-none px-2.5 text-xs" onClick={() => onStep(0)}>
            {t('今天')}
          </Button>
          <Button type="button" size="xs" variant="ghost" className="h-7 rounded-none px-2" aria-label={nextLabel} onClick={() => onStep(1)}>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
        <h3 className="text-[13px] font-semibold tabular-nums text-foreground">{primary}</h3>
        {secondary && <span className="text-xs text-muted">{secondary}</span>}
        {mode !== 'month' && sprintDay > 0 && (
          <span className={styles.sprintBadge}>{t('版本第 {0} 天', sprintDay)}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onCreateDay && mode === 'day' && !mobile && <Button type="button" size="xs" variant="secondary"
          aria-label={t('为 {0} 新建需求', activeDate)} onClick={() => onCreateDay(activeDate)}>
          <Plus aria-hidden />{t('为当天新建')}
        </Button>}
        {!mobile && (
          <SegmentedControl
            ariaLabel={t('日历视图')}
            value={mode}
            layoutId="rm-calendar-mode-pill"
            options={[
              { key: 'day', label: t('日') },
              { key: 'week', label: t('周') },
              { key: 'month', label: t('月') },
            ]}
            onChange={onModeChange}
          />
        )}

        {hasVersionWindow && !mobile && mode === 'month' && (
          <Toggle
            size="sm"
            pressed={focusWindow}
            onPressedChange={onFocusWindowChange}
            className="h-7 rounded-full px-2.5 text-xs"
          >
            {t('仅看版本周期')}
          </Toggle>
        )}

        {!mobile && (
          <Tooltip delay={120}>
            <TooltipTrigger aria-label={t('图例说明')} className={styles.legendBtn}>
              <span className={styles.legendDot} data-tone="accent" aria-hidden="true" />
              <span className={styles.legendDot} data-tone="warning" aria-hidden="true" />
              <span className={styles.legendDot} data-tone="success" aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent placement="bottom" className={styles.legendTooltip}>
              <div className={styles.legendList}>
                <span className={styles.legendRow}><Flag aria-hidden="true" className="size-3 text-accent" />{t('版本里程碑')}</span>
                <span className={styles.legendRow}><span className={styles.legendBar} data-tone="muted" />{t('待开始')}</span>
                <span className={styles.legendRow}><span className={styles.legendBar} data-tone="accent" />{t('开发中 / 待评审')}</span>
                <span className={styles.legendRow}><span className={styles.legendBar} data-tone="warning" />{t('测试中')}</span>
                <span className={styles.legendRow}><span className={styles.legendBar} data-tone="success" />{t('已完成')}</span>
                <span className={styles.legendRow}><span className={styles.legendDot} data-tone="danger" />{t('Git 异常')}</span>
              </div>
            </TooltipContent>
          </Tooltip>
        )}

        {!mobile && (
          <Button
            type="button"
            size="xs"
            variant={dockOpen ? 'secondary' : 'outline'}
            aria-expanded={dockOpen}
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
            onClick={onToggleDock}
          >
            {dockOpen ? <PanelRightClose aria-hidden="true" className="size-3.5" /> : <PanelRightOpen aria-hidden="true" className="size-3.5" />}
            <span>{t('排期栏')}</span>
            {unscheduledCount > 0 && <span className="font-mono text-[11px] text-foreground tabular-nums">({unscheduledCount})</span>}
          </Button>
        )}
      </div>
    </div>
  )
}
