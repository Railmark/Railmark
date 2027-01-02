'use client'

import { useId, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { label as l } from '@/lib/kickoff/draft'
import styles from './rail-assistant.module.scss'

export function SimpleDisclosure({
  summary,
  count,
  defaultOpen = false,
  className,
  children,
}: {
  summary: ReactNode
  count?: number
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={cn(styles.disclosure, className)}>
      <button
        type="button"
        className={styles.disclosureHead}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((prev) => !prev)}
      >
        <ChevronRight size={13} className={styles.disclosureChev} aria-hidden />
        <span>{summary}</span>
        {count !== undefined && <span className={styles.disclosureCount}>{count}</span>}
      </button>
      <div id={id} hidden={!open} className={styles.disclosureBody}>
        {children}
      </div>
    </div>
  )
}

export function CriteriaDisclosure({
  items,
  picked,
  defaultOpen,
  title,
  onSelect,
  rowPrefix = 'C',
}: {
  items: string[]
  picked?: string
  defaultOpen?: boolean
  title?: string
  onSelect?: (index: number) => void
  rowPrefix?: string
}) {
  const initialOpen = defaultOpen ?? items.length <= 4
  const [open, setOpen] = useState(initialOpen)
  const id = useId()
  if (!items.length) return null
  const labelText = title ?? l('验收条件', 'Acceptance criteria')
  const pickedInside = !!picked && picked.startsWith(rowPrefix)
  const expanded = open || pickedInside
  return (
    <div className={styles.disclosure}>
      <button
        type="button"
        className={styles.disclosureHead}
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setOpen((prev) => !prev)}
      >
        <ChevronRight size={13} className={styles.disclosureChev} aria-hidden />
        <span>{labelText}</span>
        <span className={styles.disclosureCount}>{items.length}</span>
      </button>
      <ol id={id} hidden={!expanded} className={styles.flatAc}>
        {items.map((text, i) => {
          const rowId = rowPrefix + i
          return (
            <li key={i} tabIndex={-1} data-row={rowId} data-picked={picked === rowId}>
              <span className={styles.acIdx}>{i + 1}</span>
              {onSelect ? (
                <button type="button" data-picked={picked === rowId || undefined} onClick={() => onSelect(i)}>
                  {text}
                </button>
              ) : (
                <span data-picked={picked === rowId || undefined}>{text}</span>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
