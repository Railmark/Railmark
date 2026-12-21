'use client'

import { ComboBox } from '@heroui/react/combo-box'
import { Description } from '@heroui/react/description'
import { Input as HeroInput } from '@heroui/react/input'
import { Label } from '@heroui/react/label'
import { ListBox } from '@heroui/react/list-box'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { renderScrollViewport } from './scroll-area'

export interface PresetOption {
  id: string
  label: string
  hint?: string
}

export function PresetComboBox({
  id,
  label,
  description,
  value,
  placeholder,
  options,
  onChange,
  inputClassName,
}: {
  id: string
  label: string
  description?: ReactNode
  value: string
  placeholder?: string
  options: readonly PresetOption[]
  onChange: (value: string) => void
  inputClassName?: string
}) {
  return (
    <ComboBox
      variant="secondary"
      fullWidth
      allowsCustomValue
      menuTrigger="focus"
      defaultFilter={() => true}
      inputValue={value}
      selectedKey={options.some(opt => opt.id === value) ? value : null}
      onInputChange={onChange}
      onSelectionChange={key => {
        if (key !== null) onChange(String(key))
      }}
      className="min-w-0 gap-1.5"
    >
      <Label>{label}</Label>
      <ComboBox.InputGroup>
        <HeroInput id={id} placeholder={placeholder} className={cn('min-w-0', inputClassName)} />
        <ComboBox.Trigger />
      </ComboBox.InputGroup>
      {description && <Description className="text-xs leading-relaxed">{description}</Description>}
      <ComboBox.Popover className="overflow-hidden!">
        <ListBox render={renderScrollViewport} className="max-h-[inherit] scroll-py-1 overscroll-contain">
          {options.map(item => (
            <ListBox.Item key={item.id} id={item.id} textValue={item.label} className="items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className={cn('block truncate', inputClassName)}>{item.label}</span>
                {item.hint && <Description className="block text-xs">{item.hint}</Description>}
              </div>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </ComboBox.Popover>
    </ComboBox>
  )
}
