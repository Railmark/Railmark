'use client'

import { ChevronDown, ChevronRight, Plus, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import type { Requirement, Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { buildVersionSegments, groupMemberRequirements } from './member-types'
import { describeAssignment, memberLabel, pendingAssignment, scheduledDates, staffRows } from './staffing-data'
import type { ActorWorkload } from './workload-utils'
import roster from './member-island.module.scss'
import styles from './team-island.module.scss'

export function MemberLoadSection({
  actor,
  actors,
  data,
  workload,
  openReqCount,
  editable,
  onEditAssignment,
}: {
  actor: TeamActor
  actors: TeamActor[]
  data: Workspace | null | undefined
  workload?: ActorWorkload
  openReqCount: number
  editable: boolean
  onEditAssignment: (assignment: Assignment) => void
}) {
  const [showReleased, setShowReleased] = useState(false)
  const load = workload?.percent ?? 0
  const segments = useMemo(() => buildVersionSegments(workload), [workload])
  const openVersions = useMemo(() => (data?.versions ?? []).filter(v => v.state === 'open'), [data?.versions])
  const actorRows = useMemo(
    () => (data ? staffRows(data, actors).filter(r => r.actorId === actor.id && r.assignments.length > 0) : []),
    [data, actors, actor.id],
  )
  const activeRows = actorRows.filter(r => r.version?.state !== 'released')
  const releasedRows = actorRows.filter(r => r.version?.state === 'released')
  const conflicts = useMemo(() => {
    const seen = new Set<string>()
    const list: { key: string; startDate: string; endDate: string; percent: number; target?: Assignment }[] = []
    for (const row of activeRows) {
      for (const issue of row.issues) {
        const key = `${issue.startDate}:${issue.endDate}:${issue.percent}`
        if (seen.has(key)) continue
        seen.add(key)
        const target = activeRows.flatMap(r => r.assignments).find(a => issue.ids.includes(a.id)) ?? row.assignments[0]
        list.push({ key, startDate: issue.startDate, endDate: issue.endDate, percent: issue.percent, target })
      }
    }
    return list
  }, [activeRows])

  const fullLabel = memberLabel(actor)

  function renderAssignmentRows(rows: typeof activeRows) {
    return rows.flatMap(row => row.assignments.map(a => {
      const versionName = row.version?.name ?? t('未入版')
      const period = a.percent ? `${a.startDate} → ${a.endDate}` : t('待排时间')
      const pctLabel = a.percent ? `${a.percent}%` : t('待排时间')
      const content = (
        <>
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-xs font-medium text-foreground">
              {versionName}{a.role ? ` · ${a.role}` : ''}
            </div>
            <div className="truncate font-mono text-[11px] tabular-nums text-muted">{period}</div>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-foreground">
            {pctLabel}
          </span>
        </>
      )
      return editable ? (
        <button
          key={a.id}
          type="button"
          aria-label={t('编辑 {0} {1} {2}', fullLabel, versionName, describeAssignment(a))}
          className={roster.allocRow}
          onClick={() => onEditAssignment(a)}
        >
          {content}
        </button>
      ) : (
        <div key={a.id} className={roster.allocRow}>{content}</div>
      )
    }))
  }

  return (
    <section className={styles.inspectorSection} aria-label={t('版本负荷')}>
      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted">{t('版本负荷')}</span>
          {openReqCount > 0 && load === 0 ? (
            <span className={styles.statusPill} data-tone="warn">{t('有需求未排期')}</span>
          ) : (
            <span className={styles.statusPill} data-tone={load > 100 ? 'danger' : load > 0 ? 'accent' : undefined}>
              <span className="font-mono tabular-nums">{load}%</span>
            </span>
          )}
        </div>
        {editable && openVersions.length > 0 && (
          <Button type="button" size="xs" variant="ghost" className="h-6 shrink-0 whitespace-nowrap rounded-full px-2 text-[11px]"
            onClick={() => onEditAssignment({ ...pendingAssignment(openVersions[0].id, actor.id), ...scheduledDates(openVersions[0]) })}>
            <Plus className="size-3 shrink-0" aria-hidden="true" />
            <span>{t('新增排期')}</span>
          </Button>
        )}
      </div>

      <Tip content={workload?.breakdown || undefined} disabled={!workload?.breakdown}><div className={roster.stackedTrack} aria-hidden="true">
        {segments.map(seg => (
          <span key={seg.id} className={roster.stackedSeg} style={{ width: `${seg.widthPct}%`, background: seg.color }} />
        ))}
      </div></Tip>

      {conflicts.length > 0 && (
        <div className="flex flex-col gap-1">
          {conflicts.map(c => (
            <button
              key={c.key}
              type="button"
              disabled={!editable || !c.target}
              className={roster.conflictRow}
              onClick={() => c.target && onEditAssignment(c.target)}
            >
              <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono tabular-nums">{c.startDate} → {c.endDate} · {c.percent}%</span>
            </button>
          ))}
        </div>
      )}

      {activeRows.length > 0 ? (
        <div className="flex flex-col gap-1.5">{renderAssignmentRows(activeRows)}</div>
      ) : (
        <p className="text-xs text-muted">{t('尚未安排投入')}</p>
      )}

      {releasedRows.length > 0 && (
        <div className="pt-0.5">
          <button type="button" aria-expanded={showReleased}
            className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium text-muted hover:text-foreground"
            onClick={() => setShowReleased(prev => !prev)}>
            {showReleased ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
            <span>{t('已发布版本 ({0})', releasedRows.length)}</span>
          </button>
          {showReleased && <div className="mt-1.5 flex flex-col gap-1.5">{renderAssignmentRows(releasedRows)}</div>}
        </div>
      )}
    </section>
  )
}

export function MemberWorkSection({
  reqs,
  data,
}: {
  reqs: Requirement[]
  data: Workspace | null | undefined
}) {
  const openRequirement = useWorkspace(s => s.openRequirement)
  const [groupMode, setGroupMode] = useState<'direction' | 'version'>('direction')
  const versions = data?.versions ?? []
  const versionNameById = useMemo(() => new Map(versions.map(v => [v.id, v.name])), [versions])
  const groups = useMemo(() => groupMemberRequirements(reqs, versions, groupMode), [reqs, versions, groupMode])

  return (
    <section className={styles.inspectorSection} aria-label={t('在途业务与需求')}>
      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
        <span className="text-[11px] font-semibold text-muted">
          {t('在途需求')} <span className="font-mono tabular-nums">({reqs.length})</span>
        </span>
        <div className={roster.groupSeg} role="tablist" aria-label={t('在途需求分组方式')}>
          <button type="button" role="tab" aria-selected={groupMode === 'direction'} className={roster.groupSegBtn}
            onClick={() => setGroupMode('direction')}>{t('按业务线')}</button>
          <button type="button" role="tab" aria-selected={groupMode === 'version'} className={roster.groupSegBtn}
            onClick={() => setGroupMode('version')}>{t('按版本')}</button>
        </div>
      </div>

      {!reqs.length ? (
        <p className="text-xs text-muted">{t('暂无在途需求')}</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {groups.map(group => (
            <div key={group.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-muted">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: group.color }} aria-hidden="true" />
                  <span className="truncate text-foreground">{group.label}</span>
                </span>
                <span className="shrink-0 font-mono tabular-nums">{group.items.length}</span>
              </div>
              <div className="flex flex-col gap-1">
                {group.items.map(req => {
                  const secondary = groupMode === 'direction'
                    ? (versionNameById.get(req.versionId) ?? t('未入版'))
                    : (req.direction?.trim() || t('未归属业务线'))
                  return (
                    <button key={req.id} type="button" className={roster.reqRow}
                      onClick={() => openRequirement(req.id, req.versionId)}>
                      <span className="shrink-0 font-mono text-[11px] text-muted">{req.key}</span>
                      <span className="min-w-0 flex-1 truncate text-left text-xs font-medium text-foreground">{req.title}</span>
                      <span className={roster.reqTag}>{secondary}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
