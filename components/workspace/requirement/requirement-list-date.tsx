'use client'

import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import type { Requirement } from '../../../lib/mygo'
import { plan } from '../../../lib/planning/actions'
import { outside } from '../../../lib/planning/workspace'
import { cn } from '../../../lib/utils'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { ErrorLine } from '../../ui/form-parts'
import { Input } from '../../ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../../ui/popover'
import { useAsyncAction } from '../shared/use-async-action'

export function RequirementListDate({ item, compact }: { item: Requirement, compact?: boolean }) {
  const version = useWorkspace(s => s.data?.versions.find(v => v.id === item.versionId))
  const [draft, setDraft] = useState<{ date: string, revision: number }>()
  const { busy, error, run, clearError } = useAsyncAction()
  const planned = item.plannedDate || ''
  const invalid = version && outside(planned, version)
  const label = planned || '未定日期'

  async function save(plannedDate: string) {
    if (!draft) return
    const saved = await run(() => plan({ kind: 'batch', ids: [item.id], plannedDate }, draft.revision))
    if (saved) setDraft(undefined)
  }

  if (version?.state === 'released') return compact ? null : <span className="text-xs text-muted">{label}</span>

  return (
    <Popover open={!!draft} onOpenChange={open => {
      if (busy) return
      clearError()
      setDraft(open ? { date: planned, revision: useWorkspace.getState().data?.planning?.revision ?? 0 } : undefined)
    }}>
      <PopoverTrigger>
        <Button type="button" size="xs" variant="ghost" aria-label={`${item.key} 计划日 · ${label}`}
          className={cn('h-7 gap-1 px-1.5 text-xs tabular-nums', invalid ? 'text-warning' : 'text-muted')}>
          <CalendarDays aria-hidden="true" />{compact ? '改期' : label}{invalid && ' · 越界'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60">
        {draft && (
          <form className="space-y-2" onSubmit={e => { e.preventDefault(); void save(draft.date) }}>
            <p className="text-xs text-muted">{item.key} · 计划日</p>
            <Input aria-label="计划日期" type="date" value={draft.date} disabled={busy}
              onChange={event => setDraft({ ...draft, date: event.target.value })} />
            {version && outside(draft.date, version) && <p className="text-xs text-warning">超出版本时间，保存后将标记越界。</p>}
            <ErrorLine message={error} />
            {error && <div className="flex flex-wrap items-center gap-1">
              <p className="text-xs text-muted">当前计划日 · {label}</p>
              <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void run(async () => {
                await useWorkspace.getState().reload()
                setDraft({ ...draft, revision: useWorkspace.getState().data?.planning?.revision ?? 0 })
              })}>重新核对</Button>
            </div>}
            <div className="flex justify-end gap-1.5">
              <Button type="button" size="xs" variant="ghost" disabled={!planned || busy} onClick={() => void save('')}>清空日期</Button>
              <Button type="submit" size="xs" disabled={busy || draft.date === planned} isPending={busy}>保存</Button>
            </div>
          </form>
        )}
      </PopoverContent>
    </Popover>
  )
}
