'use client'

import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import styles from './assistant.module.scss'

type Props = Pick<ComponentProps<typeof Button>, 'onClick' | 'disabled' | 'children' | 'size'> & {
  pending: boolean
  progress: string
}

export function AssistantAction({ pending, progress, children, disabled, ...props }: Props) {
  return (
    <Button type="button" {...props} className={styles.submit} disabled={disabled || pending} data-working={pending} aria-live="polite">
      {pending ? <><Spinner aria-hidden color="current" />{progress}</> : children}
    </Button>
  )
}
