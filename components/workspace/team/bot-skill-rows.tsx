'use client'

import { ChevronDown, Search, X } from 'lucide-react'
import { useRef, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import styles from './bot-skills.module.scss'

export function SkillRowText({ name, badge, children }: { name: string, badge?: string, children?: ReactNode }) {
  return (
    <span className={styles.rowText}>
      <span className={styles.rowTitle}>
        <OverflowTip className={styles.rowName}>{name}</OverflowTip>
        {badge ? <span className={styles.rowBadge}>{badge}</span> : null}
      </span>
      {children ? <span className={styles.rowSubtitle}>{children}</span> : null}
    </span>
  )
}

export function SkillPreviewButton({ label, expanded, controls, onClick }: {
  label: string, expanded: boolean, controls?: string, onClick: () => void,
}) {
  return (
    <Button type="button" size="icon-xs" variant="ghost" className={styles.rowAction}
      aria-label={label} aria-expanded={expanded} aria-controls={controls} onClick={onClick}>
      <ChevronDown aria-hidden="true" />
    </Button>
  )
}

export function SkillSearch({ inputRef, label, placeholder, value, clearLabel, onChange, onClear, onSubmit }: {
  inputRef?: RefObject<HTMLInputElement | null>
  label: string
  placeholder: string
  value: string
  clearLabel: string
  onChange: (value: string) => void
  onClear: () => void
  onSubmit?: () => void
}) {
  const ownRef = useRef<HTMLInputElement>(null)
  const input = inputRef ?? ownRef

  return (
    <InputGroup variant="secondary" className={styles.searchField}>
      <InputGroupAddon><Search aria-hidden="true" className="size-3.5" /></InputGroupAddon>
      <InputGroupInput ref={input} aria-label={label} placeholder={placeholder}
        value={value} onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (onSubmit && !event.nativeEvent.isComposing && event.key === 'Enter') {
            event.preventDefault()
            onSubmit()
          }
        }} />
      {value ? (
        <InputGroupAddon align="inline-end">
          <Button type="button" size="icon-xs" variant="ghost" className={styles.rowAction}
            aria-label={clearLabel} onClick={() => { onClear(); input.current?.focus() }}>
            <X aria-hidden="true" />
          </Button>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}
