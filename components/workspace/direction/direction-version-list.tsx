'use client'

import { t } from '@/lib/i18n'
import { ArrowRight, Layers, Plus } from 'lucide-react'
import { useState } from 'react'
import { PRIORITIES, REQUIREMENT_STATES, priorityRank } from '@/lib/constants'
import type { GitChecksByDirectory } from '@/lib/git-checks'
import type { OpenSource } from '@/lib/requirement-source'
import type { Requirement, Version } from '@/lib/mygo'
import type { GitRequest } from '@/lib/types'
import { Button } from '@/components/ui/button'
import { RequirementListRow } from '../requirement/requirement-list-row'
import { StateGlyph, VersionStatus } from '../shared/status'
import type { DirectionGroupBy } from './direction-controls'

interface DirectionGroup {
  key: string
  label: string
  version?: Version
  state?: string
  items: Requirement[]
}

function buildGroups(
  items: Requirement[],
  versions: Version[],
  groupBy: DirectionGroupBy,
): DirectionGroup[] {
  if (groupBy === 'state') {
    return REQUIREMENT_STATES
      .map(s => ({ key: s.id, label: s.label, state: s.id, items: items.filter(r => r.state === s.id) }))
      .filter(g => g.items.length > 0)
  }
  if (groupBy === 'priority') {
    const sorted = [...items].sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority))
    return PRIORITIES
      .map(p => ({ key: p.id, label: p.label, items: sorted.filter(r => (r.priority || 'none') === p.id) }))
      .filter(g => g.items.length > 0)
  }
  const byVersion = Map.groupBy(items, item => item.versionId)
  const orderedVersions = versions.filter(v => (byVersion.get(v.id)?.length ?? 0) > 0)
  const groups: DirectionGroup[] = orderedVersions.map(v => ({
    key: `v-${v.id}`,
    label: v.name,
    version: v,
    items: byVersion.get(v.id) ?? [],
  }))
  const waiting = byVersion.get(0)
  if (waiting?.length) groups.unshift({ key: 'waiting', label: t('待排期'), items: waiting })
  const knownIds = new Set(versions.map(v => v.id))
  const orphans = items.filter(item => item.versionId && !knownIds.has(item.versionId))
  if (orphans.length > 0) {
    groups.push({ key: 'v-unlinked', label: t('版本待核对'), items: orphans })
  }
  return groups
}

export function DirectionVersionList({
  requirements,
  versions,
  subIssuesByParent,
  groupBy,
  checks,
  onCreate,
  onOpen,
  onOpenSource,
  onVersion,
  onProject,
  onGit,
  onDirection,
}: {
  requirements: Requirement[]
  versions: Version[]
  subIssuesByParent: Map<number, Requirement[]>
  groupBy: DirectionGroupBy
  checks: GitChecksByDirectory
  onCreate?: (versionId?: number) => void
  onOpenSource?: OpenSource
  onOpen: (requirement: Requirement) => void
  onVersion: (id: number) => void
  onProject: (id: number, triggerId: string) => void
  onGit: (request: GitRequest) => void
  onDirection: (direction: string) => void
}) {
  const [openRows, setOpenRows] = useState<Record<number, boolean>>({})
  const versionNames = new Map(versions.map(v => [v.id, v.name]))
  const groups = buildGroups(requirements, versions, groupBy)

  return (
    <div className="rm-enter space-y-3.5">
      {groups.map(group => {
        const total = group.items.filter(item => item.state !== 'canceled').length
        const done = group.items.filter(item => item.state === 'done').length
        return (
          <section key={group.key} className="overflow-hidden rounded-xl border border-border bg-surface">
            <h3 className="flex flex-wrap items-center justify-between gap-2 border-b border-separator bg-[var(--surface-secondary)] px-3 py-1.5 text-xs font-semibold text-foreground wrap-anywhere">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                {group.state ? (
                  <StateGlyph state={group.state} />
                ) : (
                  <Layers aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
                )}
                <span className="truncate">{group.label}</span>
                {group.version && <VersionStatus state={group.version.state} />}
                {group.version?.releaseDate && (
                  <>
                    <span className="font-mono text-[11px] font-normal text-muted">{group.version.releaseDate}</span>
                    <span aria-hidden="true" className="font-normal text-muted/60">·</span>
                  </>
                )}
                <span className="font-mono text-[11px] font-normal tabular-nums text-muted">
                  {group.version ? (total ? `${done} / ${total}` : t('暂无有效需求')) : group.items.length}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {group.version && (
                  <Button type="button" size="xs" variant="ghost" className="h-6.5 px-2 text-[11px] text-muted hover:text-foreground"
                    onClick={() => onVersion(group.version!.id)}>
                    <span>{t('进入版本')}</span>
                    <ArrowRight aria-hidden="true" className="size-3" />
                  </Button>
                )}
                {onCreate && group.version?.state !== 'released' && group.key !== 'v-unlinked' && (
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={t('在{0}新建需求', group.label)} title={t('新建需求')} onClick={() => onCreate(group.key === 'waiting' ? 0 : group.version?.id)}>
                    <Plus aria-hidden="true" className="size-3.5" />
                  </Button>
                )}
              </span>
            </h3>
            <div className="divide-y divide-separator">
              {group.items.map(item => {
                const childrenItems = subIssuesByParent.get(item.id) ?? []
                const hasDetails = childrenItems.length > 0 || item.projects.length > 0
                const open = hasDetails && (openRows[item.id] ?? false)
                return (
                  <RequirementListRow
                    key={item.id}
                    requirement={item}
                    childrenItems={childrenItems}
                    open={open}
                    checks={checks}
                    versionName={groupBy !== 'version' ? versionNames.get(item.versionId) : undefined}
                    showDirection={false}
                    onToggleOpen={value => setOpenRows(prev => ({ ...prev, [item.id]: value }))}
                    onOpen={row => row.parentId || !onOpenSource ? onOpen(row) : onOpenSource(row, groups)}
                    onProject={onProject}
                    onGit={onGit}
                    onDirection={onDirection}
                  />
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
