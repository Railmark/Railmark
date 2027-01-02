'use client'
import { ToggleButton } from '@heroui/react/toggle-button'
import type { ComponentProps } from 'react'
import { Tip } from './tip'
export function Toggle({ pressed, onPressedChange, disabled, size, variant, title, ...props }: Omit<ComponentProps<typeof ToggleButton>, 'size' | 'variant'> & {
  title?: string, pressed?: boolean, onPressedChange?: (value: boolean) => void, disabled?: boolean,
  size?: 'sm' | 'default' | 'lg', variant?: 'default' | 'outline',
}) {
  const button = <ToggleButton size={size === 'lg' ? 'lg' : 'sm'} isSelected={pressed} onChange={onPressedChange} isDisabled={disabled} {...props} />
  return title ? <Tip content={title} disabled={disabled}>{button}</Tip> : button
}
