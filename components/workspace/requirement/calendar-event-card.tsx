'use client'

import { t } from '@/lib/i18n'
import { Clock, CornerDownRight, Flag, X } from 'lucide-react'
import { slotDurationHours } from '@/lib/calendar-time'
import { StateGlyph } from '../shared/status'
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
      <div className={styles.eventPill} data-milestone="true" title={title}>
        <Flag aria-hidden="true" className="size-2.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      </div>
    )
  }

  const isTimedGrid = !allDay && viewType === 'timeGridDay'
  if (isTimedGrid) {
    const startTime = String(props.startTime ?? '')
    const endTime = String(props.endTime ?? '')
    const hours = slotDurationHours(startTime, endTime)
    const meta = [props.direction, props.repoName].filter(Boolean).join(' · ')
    const fullTip = [
      `${startTime}–${endTime}${hours ? ` (${hours}h)` : ''}`,
      props.key ? String(props.key) : '',
      title,
      props.assignee ? String(props.assignee) : '',
      meta,
    ].filter(Boolean).join(' · ')

    return (
      <div className={styles.timeBlock} data-planned-date={dateIso} data-state={String(props.state ?? '')} title={fullTip}>
        <div className={styles.blockTop}>
          <span className={styles.blockTime}>
            <span>{startTime}</span>
            <span className={styles.blockEndTime}>–{endTime}</span>
            {hours ? <span className={styles.blockHours}> · {hours}h</span> : null}
          </span>
          {Boolean(props.key) && <span className={styles.blockKey}>{String(props.key)}</span>}
          {props.priority === 'urgent' && props.state !== 'done' && (
            <span className={styles.urgentTag}>{t('紧急')}</span>
          )}
          {Boolean(props.assignee) && <span className={styles.blockAssignee}>{String(props.assignee)}</span>}
          {!readOnly && reqId > 0 && onClearSlot && (
            <button
              type="button"
              className={styles.slotQuickBtn}
              aria-label={t('移回全天')}
              title={t('移回全天')}
              onClick={e => { e.stopPropagation(); onClearSlot(reqId, dateIso) }}
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          )}
        </div>
        <div className={styles.blockTitle}>{title}</div>
        {meta && (
          <div className={styles.blockFoot}>
            <span className="truncate">{meta}</span>
            {Boolean(props.hasIssues) && <span className={styles.issueDot}>{t('Git 异常')}</span>}
          </div>
        )}
      </div>
    )
  }

  const startTime = String(props.startTime ?? '')
  const canQuickSlot = !readOnly && allDay && viewType === 'timeGridDay' && reqId > 0 && !!onQuickSlot
  const isDayGrid = viewType === 'dayGridMonth' || viewType === 'dayGridWeek'

  return (
    <div
      className={styles.eventPill}
      data-planned-date={dateIso}
      data-state={String(props.state ?? '')}
      data-priority={String(props.priority ?? '')}
      data-week={viewType === 'dayGridWeek' || undefined}
      title={`${startTime ? `${startTime} ` : ''}${props.direction ? `[${String(props.direction)}] ` : ''}${props.key ? `${String(props.key)} ` : ''}${title}${props.versionName ? ` · ${String(props.versionName)}` : ''}${props.repoName ? ` · ${String(props.repoName)}` : ''}`}
    >
      {Boolean(props.isSubIssue) && <CornerDownRight aria-hidden="true" className="size-2.5 shrink-0 text-muted" />}
      <StateGlyph state={String(props.state ?? 'todo')} className="size-3 shrink-0" />
      <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      {isDayGrid && startTime && (
        <span className={styles.pillTime}>{startTime}</span>
      )}
      {canQuickSlot && (
        <button
          type="button"
          className={styles.pillSlotBtn}
          aria-label={t('排入时段')}
          title={t('排入时段')}
          onClick={e => { e.stopPropagation(); onQuickSlot(reqId, dateIso) }}
        >
          <Clock aria-hidden="true" className="size-2.5" />
          <span>{t('排入时段')}</span>
        </button>
      )}
      {(Boolean(props.hasIssues) || (props.priority === 'urgent' && props.state !== 'done')) ? (
        <span aria-label={props.hasIssues ? t('Git 异常') : t('紧急')} className="size-1.5 shrink-0 rounded-full bg-danger" />
      ) : null}
    </div>
  )
}
