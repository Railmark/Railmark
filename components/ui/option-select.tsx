'use client'

import { cn } from '../../lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select'

interface Option {
  value: string
  label: string
}

export function OptionSelect({ value, options, onChange, id, label, 'aria-label': ariaLabel, className, disabled }: {
  value: string
  options: readonly Option[]
  onChange: (value: string) => void
  id?: string
  label?: string
  'aria-label'?: string
  className?: string
  disabled?: boolean
}) {
  const accessibleLabel = ariaLabel ?? label
  return (
    <Select
      aria-label={accessibleLabel}
      aria-labelledby={!accessibleLabel && id ? `${id}-label` : undefined}
      className={cn('min-w-0', className)}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
    >
      <SelectTrigger id={id} aria-label={accessibleLabel} className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map(option => (
          <SelectItem value={option.value} key={option.value} textValue={option.label}>{option.label}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
