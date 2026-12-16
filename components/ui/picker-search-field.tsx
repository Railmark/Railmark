'use client'

import { SearchField } from '@heroui/react/search-field'
import { Search, X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'

export function PickerSearchField({ label, disabled, bare, className, ...props }: ComponentProps<typeof SearchField.Input> & {
  label: string
  disabled?: boolean
  bare?: boolean
}) {
  return (
    <SearchField aria-label={label} variant={bare ? 'primary' : 'secondary'} fullWidth isDisabled={disabled}
      className={cn(bare && '[&_.search-field__group]:rounded-none [&_.search-field__group]:border-0 [&_.search-field__group]:bg-transparent [&_.search-field__group]:shadow-none [&_.search-field__group]:ring-0 [&_.search-field__group]:px-0', className)}>
      <SearchField.Group>
        <SearchField.SearchIcon><Search aria-hidden="true" /></SearchField.SearchIcon>
        <SearchField.Input {...props} />
        <SearchField.ClearButton><X aria-hidden="true" data-slot="close-button-icon" /></SearchField.ClearButton>
      </SearchField.Group>
    </SearchField>
  )
}
