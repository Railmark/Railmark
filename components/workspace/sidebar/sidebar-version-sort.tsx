'use client'

import { renderScrollViewport } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import { Dropdown } from '@heroui/react/dropdown'
import { Check, ListFilter } from 'lucide-react'
import { useState } from 'react'
import { isVersionSortMode, versionSortModes } from '@/lib/version-order'
import type { VersionSortMode } from '@/lib/version-order'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent } from '@/components/ui/tooltip'

export function SidebarVersionSort({ mode, disabled, onChange }: {
  mode: VersionSortMode
  disabled?: boolean
  onChange: (mode: VersionSortMode) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const selected = versionSortModes.find(option => option.value === mode) ?? versionSortModes[0]
  const label = t('版本排序，{0}', selected.label)

  async function changeMode(value: string): Promise<void> {
    if (!isVersionSortMode(value) || saving || value === mode) return
    setSaving(true)
    try {
      await onChange(value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dropdown>
      <Tooltip>
        <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} isPending={saving} aria-label={label}>
          <ListFilter aria-hidden="true" />
        </Button>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
      <Dropdown.Popover placement="bottom end" className="z-50"
        UNSTABLE_portalContainer={typeof document === 'undefined' ? undefined : document.body}>
        <Dropdown.Menu render={renderScrollViewport} aria-label={t('版本排序')} selectionMode="single" selectedKeys={[selected.value]}
          onAction={key => void changeMode(String(key))}>
          {versionSortModes.map(option => (
            <Dropdown.Item key={option.value} id={option.value} isDisabled={saving} textValue={option.label}>
              {option.label}
              <Dropdown.ItemIndicator>
                {({ isSelected }) => isSelected ? <Check aria-hidden="true" className="size-3.5" /> : null}
              </Dropdown.ItemIndicator>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
