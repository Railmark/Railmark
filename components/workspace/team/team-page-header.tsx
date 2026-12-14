'use client'

import type { ReactNode } from 'react'

export function TeamPageHeader({ headingId, title, meta, actions }: {
  headingId: string
  title: string
  meta?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <h1 data-detail-heading id={headingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
          {title}
        </h1>
        {meta && <p className="text-xs tabular-nums text-muted">{meta}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
