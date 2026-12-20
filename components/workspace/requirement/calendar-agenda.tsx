'use client'

import { t } from '../../../lib/i18n'
import type { EventInput } from '@fullcalendar/react'
import { Flag } from 'lucide-react'
import type { Requirement } from '../../../lib/mygo'
import { Button } from '../../ui/button'
import { StateGlyph } from '../shared/status'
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
        return (
          <div key={event.id} className="flex min-w-0 items-center gap-1.5 px-3 py-2.5" data-date={String(event.start)}>
            <time className="shrink-0 font-mono text-muted">{String(event.start).slice(5)}</time>
            {item ? (
              <>
                <Button size="xs" variant="ghost" type="button" className="h-auto min-h-8 min-w-0 flex-1 justify-start px-1 text-start"
                  onClick={() => onOpen(item)}>
                  <StateGlyph state={item.state} />
                  <span className="whitespace-normal wrap-anywhere">{item.title}</span>
                </Button>
                {!readOnly && <RequirementListDate item={item} compact />}
              </>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1 px-1 text-accent wrap-anywhere">
                <Flag className="size-3 shrink-0" />{event.title}
              </span>
            )}
          </div>
        )
      })}
    </section>
  )
}
