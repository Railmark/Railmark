'use client'

import type { ReactNode } from 'react'

export function TeamPageHeader({ headingId, title, meta, actions }: {
  headingId: string
  title: string
  meta?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-separator pb-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-2.5">
        <h1 data-detail-heading id={headingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
          {title}
        </h1>
        {meta && <p className="text-xs tabular-nums text-muted">{meta}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
