'use client'

import { t } from '@/lib/i18n'
import { CalendarDays } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Requirement } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import { outside } from '@/lib/planning/workspace'
import { cn } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAsyncAction } from '../shared/use-async-action'

export function RequirementListDate({ item, compact, prefix, className }: {
  item: Requirement
  compact?: boolean
  prefix?: ReactNode
  className?: string
}) {
  const version = useWorkspace(s => s.data?.versions.find(v => v.id === item.versionId))
  const [draft, setDraft] = useState<{ date: string, revision: number }>()
  const { busy, error, run, clearError } = useAsyncAction()
  const planned = item.plannedDate || ''
  const invalid = version && outside(planned, version)
  const label = planned || t('未定日期')

  async function save(plannedDate: string) {
    if (!draft) return
    const saved = await run(() => plan({ kind: 'batch', ids: [item.id], plannedDate }, draft.revision))
    if (saved) setDraft(undefined)
  }

  if (version?.state === 'released') {
    if (compact) return null
    return prefix ? (
      <span className={className}>
        {prefix}
        <CalendarDays aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        <span className={planned ? 'tabular-nums' : 'text-muted'}>{label}</span>
      </span>
    ) : <span className="text-xs text-muted">{label}</span>
  }

  return (
    <Popover open={!!draft} onOpenChange={open => {
      if (busy) return
      clearError()
      setDraft(open ? { date: planned, revision: useWorkspace.getState().data?.planning?.revision ?? 0 } : undefined)
    }}>
      <PopoverTrigger>
        <Button type="button" size="xs" variant="ghost" aria-label={t('{0} 计划日 · {1}', item.key, label)}
          className={cn('h-7 gap-1 px-1.5 text-xs tabular-nums', invalid ? 'text-warning' : 'text-muted', className)}>
          {prefix ? (
            <>
              {prefix}
              <CalendarDays aria-hidden="true" className={cn('size-3.5 shrink-0', invalid ? 'text-warning' : 'text-muted-foreground')} />
              <span className={cn(invalid ? 'text-warning' : planned ? 'text-foreground' : 'text-muted')}>
                {label}{invalid && t(' · 越界')}
              </span>
            </>
          ) : (
            <><CalendarDays aria-hidden="true" />{compact ? t('改期') : label}{invalid && t(' · 越界')}</>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={prefix ? 'start' : 'end'} className="w-60">
        {draft && (
          <form className="space-y-2" onSubmit={e => { e.preventDefault(); void save(draft.date) }}>
            <p className="text-xs text-muted">{item.key} {t('· 计划日')}</p>
            <Input aria-label={t('计划日期')} type="date" value={draft.date} disabled={busy}
              onChange={event => setDraft({ ...draft, date: event.target.value })} />
            {version && outside(draft.date, version) && <p className="text-xs text-warning">{t('超出版本时间，保存后将标记越界。')}</p>}
            <ErrorLine message={error} />
            {error && <div className="flex flex-wrap items-center gap-1">
              <p className="text-xs text-muted">{t('当前计划日 ·')} {label}</p>
              <Button type="button" variant="outline" size="xs" disabled={busy} onClick={() => void run(async () => {
                await useWorkspace.getState().reload()
                setDraft({ ...draft, revision: useWorkspace.getState().data?.planning?.revision ?? 0 })
              })}>{t('重新核对')}</Button>
            </div>}
            <div className="flex justify-end gap-1.5">
              <Button type="button" size="xs" variant="ghost" disabled={!planned || busy} onClick={() => void save('')}>{t('清空日期')}</Button>
              <Button type="submit" size="xs" disabled={busy || draft.date === planned} isPending={busy}>{t('保存')}</Button>
            </div>
          </form>
        )}
      </PopoverContent>
    </Popover>
  )
}
