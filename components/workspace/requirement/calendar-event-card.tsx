'use client'

import { t } from '@/lib/i18n'
import { Clock, CornerDownRight, Flag, X } from 'lucide-react'
import { slotDurationHours } from '@/lib/calendar-time'
import { requirementStateLabel } from '@/lib/constants'
import { StateGlyph } from '../shared/status'
import { CalendarActionTooltip, CalendarOverflowTooltip, CalendarTipCard } from './calendar-tooltip'
import styles from './requirement-calendar.module.scss'

export function CalendarEventCard({
  title,
  startStr,
  allDay,
  viewType,
  readOnly,
  props,
  onQuickSlot,
  onClearSlot,
}: {
  title: string
  startStr: string
  allDay: boolean
  viewType: string
  readOnly: boolean
  props: Record<string, unknown>
  onQuickSlot?: (reqId: number, dateIso: string) => void
  onClearSlot?: (reqId: number, dateIso: string) => void
}) {
  const reqId = Number(props.reqId ?? 0)
  const dateIso = startStr.slice(0, 10)

  if (props.milestone) {
    return (
      <CalendarOverflowTooltip
        excludeFromTabOrder
        watchKey={title}
        content={<CalendarTipCard eyebrow={dateIso} title={title} />}
      >
        <div className={styles.eventPill} data-milestone="true">
          <Flag aria-hidden="true" className="size-2.5 shrink-0" />
          <span data-ellipsis className="min-w-0 flex-1 truncate font-medium">{title}</span>
        </div>
      </CalendarOverflowTooltip>
    )
  }

  const stateStr = String(props.state ?? '')
  const stateText = stateStr ? requirementStateLabel(stateStr) : ''
  const isUrgent = props.priority === 'urgent' && stateStr !== 'done'
  const hasIssues = Boolean(props.hasIssues)
  const alertBadge = [isUrgent ? t('紧急') : '', hasIssues ? t('Git 异常') : ''].filter(Boolean).join(' · ')

  const isTimedGrid = !allDay && viewType === 'timeGridDay'
  if (isTimedGrid) {
    const startTime = String(props.startTime ?? '')
    const endTime = String(props.endTime ?? '')
    const hours = slotDurationHours(startTime, endTime)
    const meta = [props.direction, props.repoName].filter(Boolean).join(' · ')
    const tipEyebrow = [
      `${startTime}–${endTime}${hours ? ` (${hours}h)` : ''}`,
      props.key ? String(props.key) : '',
    ].filter(Boolean).join(' · ')
    const tipMeta = [props.direction, props.repoName, props.assignee, stateText].filter(Boolean).join(' · ')

    return (
      <CalendarOverflowTooltip
        excludeFromTabOrder
        watchKey={`${tipEyebrow}|${title}|${tipMeta}`}
        content={<CalendarTipCard eyebrow={tipEyebrow} badge={alertBadge} badgeTone="danger" title={title} meta={tipMeta} />}
      >
        <div className={styles.timeBlock} data-planned-date={dateIso} data-state={stateStr}>
          <div className={styles.blockTop}>
            <span className={styles.blockTime}>
              <span>{startTime}</span>
              <span data-clipped-when-hidden className={styles.blockEndTime}>–{endTime}</span>
              {hours ? <span className={styles.blockHours}> · {hours}h</span> : null}
            </span>
            {Boolean(props.key) && <span data-ellipsis className={styles.blockKey}>{String(props.key)}</span>}
            {isUrgent && <span className={styles.urgentTag}>{t('紧急')}</span>}
            {Boolean(props.assignee) && <span data-ellipsis className={styles.blockAssignee}>{String(props.assignee)}</span>}
            {!readOnly && reqId > 0 && onClearSlot && (
              <CalendarActionTooltip label={t('移回全天')}>
                <button
                  type="button"
                  className={styles.slotQuickBtn}
                  aria-label={t('移回全天')}
                  onClick={e => { e.stopPropagation(); onClearSlot(reqId, dateIso) }}
                >
                  <X aria-hidden="true" className="size-3" />
                </button>
              </CalendarActionTooltip>
            )}
          </div>
          <div data-ellipsis className={styles.blockTitle}>{title}</div>
          {meta && (
            <div className={styles.blockFoot}>
              <span data-ellipsis className="min-w-0 truncate">{meta}</span>
              {hasIssues && <span className={styles.issueDot}>{t('Git 异常')}</span>}
            </div>
          )}
        </div>
      </CalendarOverflowTooltip>
    )
  }

  const startTime = String(props.startTime ?? '')
  const canQuickSlot = !readOnly && allDay && viewType === 'timeGridDay' && reqId > 0 && !!onQuickSlot
  const isDayGrid = viewType === 'dayGridMonth' || viewType === 'dayGridWeek'
  const keyLabel = props.key ? String(props.key) : `#${reqId}`
  const pillEyebrow = [keyLabel, startTime || dateIso].join(' · ')
  const pillMeta = [props.direction, props.versionName, props.repoName, props.assignee, stateText].filter(Boolean).join(' · ')

  return (
    <CalendarOverflowTooltip
      excludeFromTabOrder
      watchKey={`${pillEyebrow}|${title}|${pillMeta}`}
      content={<CalendarTipCard eyebrow={pillEyebrow} badge={alertBadge} badgeTone="danger" title={title} meta={pillMeta} />}
    >
      <div
        className={styles.eventPill}
        data-planned-date={dateIso}
        data-state={stateStr}
        data-priority={String(props.priority ?? '')}
        data-week={viewType === 'dayGridWeek' || undefined}
        data-grid={isDayGrid || undefined}
      >
        <span className={styles.pillIdentity}>
          {Boolean(props.isSubIssue) && <CornerDownRight aria-hidden="true" className="size-2.5 shrink-0 text-muted" />}
          <StateGlyph state={stateStr || 'todo'} className="size-3 shrink-0" />
          {isDayGrid && <span data-ellipsis className="truncate font-mono tabular-nums">{keyLabel}</span>}
        </span>
        <span data-ellipsis className={styles.pillTitle}>{title}</span>
        {isDayGrid && startTime && <span data-clipped-when-hidden className={styles.pillTime}>{startTime}</span>}
        {canQuickSlot && (
          <CalendarActionTooltip label={t('排入时段')}>
            <button
              type="button"
              className={styles.pillSlotBtn}
              aria-label={t('排入时段')}
              onClick={e => { e.stopPropagation(); onQuickSlot(reqId, dateIso) }}
            >
              <Clock aria-hidden="true" className="size-2.5" />
              <span>{t('排入时段')}</span>
            </button>
          </CalendarActionTooltip>
        )}
        {(hasIssues || isUrgent) ? (
          <span aria-label={hasIssues ? t('Git 异常') : t('紧急')} className="size-1.5 shrink-0 rounded-full bg-danger" />
        ) : null}
      </div>
    </CalendarOverflowTooltip>
  )
}
