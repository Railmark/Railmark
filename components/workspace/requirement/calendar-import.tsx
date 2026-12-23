'use client'

import { t } from '@/lib/i18n'
import { useState } from 'react'
import { ensureCurrent, generation, scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { useAsyncAction } from '../shared/use-async-action'
import { readScheduleMap } from './calendar-events'
import { CalendarOverflowTooltip, CalendarTipCard } from './calendar-tooltip'

function claimKey(id: number) {
  return `railmark.req_schedule.claim.v1.${id}`
}

function candidates(requirements: Requirement[]) {
  const old = readScheduleMap()
  try {
    return requirements.flatMap(item => {
      const date = old[item.id]
      if (item.plannedDate || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return []
      return localStorage.getItem(claimKey(item.id)) ? [] : [{ item, date }]
    })
  } catch {
    return []
  }
}

export function CalendarImport({ requirements }: { requirements: Requirement[] }) {
  const [opened, setOpened] = useState(false)
  const { busy, error, run } = useAsyncAction()
  const team = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId))
  const revision = useWorkspace(state => state.data?.planning?.revision)
  const items = candidates(requirements)
  if (!items.length) return null

  function claim(item: Requirement, date: string) {
    const key = claimKey(item.id)
    const token = generation()
    const scope = scopeKey()
    const save = async () => {
      ensureCurrent(token)
      const current = useWorkspace.getState().data?.requirements.find(row => row.id === item.id)
      if (!current || current.plannedDate || localStorage.getItem(key) || readScheduleMap()[item.id] !== date) {
        throw new Error(t('计划日已变更，请重新核对。'))
      }
      await plan({ kind: 'batch', ids: [item.id], plannedDate: date }, revision)
      localStorage.setItem(key, scope)
    }
    void run(() => navigator.locks ? navigator.locks.request(key, save) : save())
  }

  return (
    <div className="text-xs">
      <Button type="button" size="xs" variant="outline" aria-expanded={opened} onClick={() => setOpened(!opened)}>
        {t('核对旧日历 ·')} {items.length}
      </Button>
      {opened && (
        <section className="mt-1.5 space-y-1.5 rounded-xl border border-border bg-surface p-3">
          <p className="text-muted">{t('旧日历只记录了编号。请核对标题，确认归属后再写入「{0}」。', team?.name ?? t('当前工作区'))}</p>
          {items.map(({ item, date }) => (
            <div key={item.id} className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 font-mono text-muted">{item.key}</span>
              <CalendarOverflowTooltip
                watchKey={item.title}
                content={<CalendarTipCard eyebrow={[item.key, date].filter(Boolean).join(' · ')} title={item.title} />}
              >
                <span data-ellipsis className="min-w-0 flex-1 truncate">{item.title}</span>
              </CalendarOverflowTooltip>
              <time className="shrink-0 font-mono text-muted tabular-nums">{date}</time>
              <Button type="button" size="xs" variant="secondary" aria-label={t('确认认领 {0}', item.key)}
                disabled={busy} onClick={() => claim(item, date)}>{t('确认认领')}</Button>
            </div>
          ))}
          <ErrorLine message={error} />
        </section>
      )}
    </div>
  )
}
