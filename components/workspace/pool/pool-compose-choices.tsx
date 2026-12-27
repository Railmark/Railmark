import { CalendarDays, Columns3, Plus } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import type { PoolDraft } from './pool-compose-draft'

export function DraftConflict({ day, original, requested, onKeep, onMove, onSeparate }: {
  day: boolean; original: string; requested: string
  onKeep: () => void; onMove: () => void; onSeparate: () => void
}) {
  const banner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    banner.current?.querySelector('button')?.focus({ preventScroll: true })
    banner.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  const heading = day ? t('草稿和本次选择的日期不同') : t('草稿和本次选择的状态不同')
  const Icon = day ? CalendarDays : Columns3
  return <div ref={banner} role="group" aria-label={heading} className="mb-5 rounded-(--rm-radius-xl) bg-(--surface-lane) p-4">
    <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon size={16} className="text-warning-soft-foreground" aria-hidden />{heading}</h3>
    <p className="my-2 text-xs text-muted">{day ? t('继续这份草稿，请确认计划日期。') : t('草稿状态为「{0}」，你选择了「{1}」列。正文和其他属性会保留。', original, requested)}</p>
    <div className="flex flex-wrap gap-2 tabular-nums">
      <Button type="button" size="xs" variant="secondary" onClick={onKeep}>
        {day ? t('保留 {0}', original.replaceAll('-', '/') || t('未定日期')) : t('保留原状态')}
      </Button>
      <Button type="button" size="xs" onClick={onMove}>{day ? t('改为 {0}', requested.replaceAll('-', '/')) : t('改为{0}', requested)}</Button>
      <Button type="button" size="xs" variant="ghost" className="text-accent-soft-foreground" onClick={onSeparate}>
        <Plus aria-hidden />{t('保留原稿，另建需求')}
      </Button>
    </div>
  </div>
}

export function OtherDrafts({ drafts, onSelect, disabled }: {
  drafts: PoolDraft[]; onSelect: (index: number) => void; disabled: boolean
}) {
  if (!drafts.length) return null
  return <Select disabled={disabled} aria-label={t('切换草稿')} value="" onValueChange={value => onSelect(+value)}>
    <SelectTrigger aria-label={t('切换草稿')} size="sm" className="h-7 min-h-7 rounded-full ps-2 text-xs">
      <span className="whitespace-nowrap">{t('其他草稿')} · {drafts.length}</span>
    </SelectTrigger>
    <SelectContent className="min-w-60 max-w-80">
      {drafts.map(({ draft }, index) => {
        const name = draft.title.trim() || t('无标题')
        return <SelectItem key={index} value={String(index)} textValue={name}>
          <span className="min-w-0 truncate">{name}</span>
          <small className="ms-auto shrink-0 text-muted tabular-nums">{draft.plannedDate || t('未定日期')}</small>
        </SelectItem>
      })}
    </SelectContent>
  </Select>
}
