'use client'

import { t } from '@/lib/i18n'
import type { EventInput } from '@fullcalendar/react'
import { Flag } from 'lucide-react'
import { normalizeDirectionName } from '@/lib/business-lines'
import { requirementStateLabel } from '@/lib/constants'
import type { Requirement } from '@/lib/mygo'
import { Button } from '@/components/ui/button'
import { StateGlyph } from '../shared/status'
import { CalendarOverflowTooltip, CalendarTipCard } from './calendar-tooltip'
import { RequirementListDate } from './requirement-list-date'

export function CalendarAgenda({ month, events, tasks, onOpen, readOnly }: {
  month: string
  readOnly: boolean
  events: EventInput[]
  tasks: ReadonlyMap<number, Requirement>
  onOpen: (item: Requirement) => void
}) {
  const rows = events.filter(event => String(event.start).startsWith(month))
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))

  return (
    <section aria-label={t('当月日程')} className="divide-y divide-separator rounded-xl border border-border bg-surface text-xs">
      {rows.length === 0 && <p className="p-4 text-muted">{t('当月暂无日程')}</p>}
      {rows.map(event => {
        const item = tasks.get(Number(event.extendedProps?.reqId))
        const dateLabel = String(event.start).slice(0, 10)
        return (
          <div key={event.id} className="flex min-w-0 items-center gap-1.5 px-3 py-2.5" data-date={String(event.start)}>
            <time dateTime={String(event.start)} className="shrink-0 font-mono text-muted">
              {dateLabel.slice(5)}
              {!event.allDay && <span className="block">{String(event.start).slice(11, 16)}</span>}
            </time>
            {item ? (
              <>
                <CalendarOverflowTooltip
                  watchKey={item.title}
                  content={
                    <CalendarTipCard
                      eyebrow={[item.key, dateLabel].filter(Boolean).join(' · ')}
                      title={item.title}
                      meta={[normalizeDirectionName(item.direction), requirementStateLabel(item.state)].filter(Boolean).join(' · ')}
                    />
                  }
                >
                  <Button size="xs" variant="ghost" type="button" className="h-auto min-h-8 min-w-0 flex-1 justify-start px-1 text-start"
                    onClick={() => onOpen(item)}>
                    <StateGlyph state={item.state} />
                    <span className="min-w-0">
                      <span data-ellipsis className="block truncate font-mono">{item.key || `#${item.id}`}</span>
                      <span data-ellipsis className="line-clamp-2 whitespace-normal wrap-anywhere">{item.title}</span>
                    </span>
                  </Button>
                </CalendarOverflowTooltip>
                {!readOnly && <RequirementListDate item={item} compact />}
              </>
            ) : (
              <CalendarOverflowTooltip
                watchKey={event.title}
                content={<CalendarTipCard eyebrow={dateLabel} title={String(event.title ?? '')} />}
              >
                <span className="inline-flex min-w-0 flex-1 items-center gap-1 px-1 text-accent">
                  <Flag className="size-3 shrink-0" />
                  <span data-ellipsis className="min-w-0 truncate">{event.title}</span>
                </span>
              </CalendarOverflowTooltip>
            )}
          </div>
        )
      })}
    </section>
  )
}
