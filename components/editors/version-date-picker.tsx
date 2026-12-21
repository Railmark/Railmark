import { t } from '@/lib/i18n'
import { format, parseISO } from 'date-fns'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { Calendar } from '../ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'

export function VersionDatePicker({ id, value, min, onChange, disabled, emptyLabel, label, compact }: {
  id: string
  value: string
  min?: string
  disabled?: boolean
  emptyLabel?: string
  label?: string
  compact?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? parseISO(value) : undefined
  const earliest = min ? parseISO(min) : undefined

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" size={compact ? 'xs' : 'default'}
          disabled={disabled} aria-label={label ? label + '：' + (value || emptyLabel || t('选择日期')) : undefined}
          className={cn(
            'w-full justify-start rounded-[var(--radius-field,0.75rem)] border border-[var(--field-border)] bg-[var(--field-well)] font-normal tabular-nums hover:border-[var(--field-border-hover)] hover:bg-[var(--field-well-hover)]',
            !value && 'text-muted',
          )}>
          <CalendarDays className="text-muted" />{value || emptyLabel || t('选择日期')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8}
        className="w-auto p-0" viewportClassName="max-h-(--available-height) overscroll-none"
        onOpenAutoFocus={event => event.preventDefault()}>
        <Calendar
          mode="single"
          autoFocus
          selected={selected}
          defaultMonth={selected ?? earliest}
          disabled={earliest && { before: earliest }}
          onSelect={day => {
            onChange(day ? format(day, 'yyyy-MM-dd') : '')
            setOpen(false)
          }}
        />
        {value && (
          <div className="border-t px-2 py-1">
            <Button type="button" variant="ghost" size="sm" className="w-full" onClick={() => { onChange(''); setOpen(false) }}>
              {t('清除日期')}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
