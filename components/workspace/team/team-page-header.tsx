'use client'

import { Chip } from '@heroui/react/chip'
import type { ReactNode } from 'react'
import { ROLE_LABELS } from '../../../lib/cloud/workflow-templates'
import { useTeamStore } from '../../../lib/cloud/team-store'

export function TeamPageHeader({ headingId, title, meta, actions }: {
  headingId: string
  title: string
  meta?: ReactNode
  actions?: ReactNode
}) {
  const { teams, activeTeamId } = useTeamStore()
  const activeTeam = teams.find(t => t.id === activeTeamId) ?? teams[0]

  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 data-detail-heading id={headingId} tabIndex={-1} className="text-[length:var(--text-heading-page)] font-semibold tracking-tight outline-none">
            {title}
          </h1>
          {activeTeam && (
            <Chip size="sm" variant="secondary">
              <Chip.Label className="font-mono">{activeTeam.issuePrefix}</Chip.Label>
            </Chip>
          )}
          {activeTeam && (
            <Chip size="sm" variant="secondary">
              <Chip.Label className="text-muted">{ROLE_LABELS[activeTeam.role]}</Chip.Label>
            </Chip>
          )}
        </div>
        {meta && <p className="text-xs tabular-nums text-muted">{meta}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}
