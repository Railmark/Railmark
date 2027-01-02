'use client'

import { CalendarClock, ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { TeamActor } from '@/lib/cloud/types'
import { t } from '@/lib/i18n'
import { OverflowTip } from '@/components/ui/tip'
import type { Version, Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { Button } from '@/components/ui/button'
import { AssignmentEditor } from './assignment-editor'
import { pendingAssignment, scheduledDates } from './staffing-data'
import styles from './my-work.module.scss'

function shortDateWindow(start?: string, end?: string): string {
  if (!start && !end) return t('未设日期')
  const fmt = (iso?: string) => (iso && iso.length >= 10 ? iso.slice(5).replace('-', '/') : iso || '?')
  return `${fmt(start)} → ${fmt(end)}`
}

interface VersionEntry {
  version: Version
  assignments: Assignment[]
  roleLabel: string
  totalPercent: number
  doneCount: number
  totalCount: number
}

function buildEntry(version: Version, data: Workspace, actor: TeamActor): VersionEntry {
  const assignments = (data.planning?.assignments ?? []).filter(
    a => a.actorId === actor.id && a.versionId === version.id,
  )
  const roles = [...new Set(assignments.map(a => a.role.trim()).filter(Boolean))]
  const totalPercent = assignments.reduce((sum, a) => sum + (a.percent || 0), 0)
  const myReqs = data.requirements.filter(
    r => r.versionId === version.id && r.state !== 'canceled'
      && (r.assigneeActorId === actor.id || r.engineerId === actor.id
        || (!r.assigneeActorId && !r.engineerId && r.assignee === actor.displayName)),
  )
  const doneCount = myReqs.filter(r => r.state === 'done').length
  return {
    version,
    assignments,
    roleLabel: roles.join(' · '),
    totalPercent,
    doneCount,
    totalCount: myReqs.length,
  }
}

export function MyWorkSchedule({
  data,
  actor,
  isAdmin,
  compact = false,
  onEditingChange,
}: {
  data: Workspace
  actor: TeamActor
  isAdmin: boolean
  compact?: boolean
  onEditingChange?: (open: boolean) => void
}) {
  const [editing, setEditing] = useState<Assignment>()
  const [showReleased, setShowReleased] = useState(false)

  const openVersions = useMemo(
    () => data.versions.filter(v => v.state === 'open'),
    [data.versions],
  )
  const openEntries = useMemo(
    () => openVersions.map(v => buildEntry(v, data, actor)),
    [openVersions, data, actor],
  )
  const releasedEntries = useMemo(
    () => data.versions
      .filter(v => v.state === 'released')
      .map(v => buildEntry(v, data, actor))
      .filter(entry => entry.assignments.length > 0 || entry.totalCount > 0),
    [data, actor],
  )

  function setEditingState(next?: Assignment) {
    setEditing(next)
    onEditingChange?.(Boolean(next))
  }

  function openNew(version?: Version) {
    const target = version ?? openVersions[0]
    if (!target) return
    setEditingState({ ...pendingAssignment(target.id, actor.id), ...scheduledDates(target) })
  }

  function renderRow(entry: VersionEntry, released: boolean) {
    const { version, assignments, roleLabel, totalPercent, doneCount, totalCount } = entry
    const first = assignments[0]
    const period = first?.startDate || first?.endDate
      ? shortDateWindow(first.startDate, first.endDate)
      : shortDateWindow(version.startDate, version.releaseDate)
    const editable = isAdmin && !released

    return (
      <div key={version.id} className={styles.schedRow}>
        <div className={styles.schedMain}>
          <div className={styles.schedTitleRow}>
            <OverflowTip className={styles.schedVersion}>{version.name}</OverflowTip>
            <span className={styles.schedDates}>{period}</span>
          </div>
          <div className={styles.schedSubRow}>
            <span className={styles.schedRole} data-empty={!roleLabel || undefined}>
              {roleLabel || t('待填职责')}
            </span>
            {totalCount > 0 ? (
              <span className={styles.schedIssues}>{t('{0}/{1} 项需求', doneCount, totalCount)}</span>
            ) : null}
          </div>
        </div>

        <div className={styles.schedRight}>
          <span className={styles.schedTrack} aria-hidden="true">
            <span
              className={styles.schedFill}
              data-over={totalPercent > 100 || undefined}
              data-zero={totalPercent === 0 || undefined}
              style={{ transform: `translateX(${Math.min(100, Math.max(0, totalPercent)) - 100}%)` }}
            />
          </span>
          {editable ? (
            <button
              type="button"
              className={styles.schedLoadBtn}
              data-over={totalPercent > 100 || undefined}
              data-empty={totalPercent === 0 || undefined}
              onClick={() => first ? setEditingState(first) : openNew(version)}
            >
              {totalPercent > 0 ? `${totalPercent}%` : `+ ${t('安排投入')}`}
            </button>
          ) : (
            <span
              className={styles.schedLoadBadge}
              data-over={totalPercent > 100 || undefined}
            >
              {totalPercent > 0 ? `${totalPercent}%` : t('待排')}
            </span>
          )}
        </div>
      </div>
    )
  }

  const content = (
    <div className={compact ? styles.schedCompact : styles.sectionCard}>
      <div className={styles.sectionHead}>
        <div className="flex items-center gap-2">
          <h3>{compact ? t('版本投入排期') : t('版本排期')}</h3>
          <span className={styles.countChip}>{openEntries.length}</span>
        </div>
        {isAdmin && openVersions.length > 0 ? (
          <Button type="button" size="xs" variant="outline" className="h-6 shrink-0 rounded-full px-2.5 text-xs"
            onClick={() => openNew()}>
            <Plus className="size-3" aria-hidden="true" />
            <span>{t('新增排期')}</span>
          </Button>
        ) : null}
      </div>

      {openEntries.length === 0 ? (
        <div className="flex items-center gap-2 py-2.5 text-xs text-muted">
          <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{t('暂无人员安排')}</span>
        </div>
      ) : (
        <div className={styles.schedList}>
          {openEntries.map(entry => renderRow(entry, false))}
        </div>
      )}

      {releasedEntries.length > 0 ? (
        <div className={styles.releasedWrap}>
          <button
            type="button"
            aria-expanded={showReleased}
            className={styles.releasedToggle}
            onClick={() => setShowReleased(prev => !prev)}
          >
            {showReleased
              ? <ChevronDown className="size-3.5" aria-hidden="true" />
              : <ChevronRight className="size-3.5" aria-hidden="true" />}
            <span>{t('已发布版本 ({0})', releasedEntries.length)}</span>
          </button>
          {showReleased ? (
            <div className={styles.schedList}>
              {releasedEntries.map(entry => renderRow(entry, true))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )

  return (
    <div className={compact ? styles.schedWrapCompact : styles.sectionTray}>
      {content}
      {editing && isAdmin ? (
        <AssignmentEditor initial={editing} data={data} onClose={() => setEditingState(undefined)} />
      ) : null}
    </div>
  )
}
