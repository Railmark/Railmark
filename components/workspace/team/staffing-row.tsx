'use client'

import { t } from '@/lib/i18n'
import { ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { CollapsePanel } from '@/components/ui/view-transition'
import { actorInitials } from './squad-actor-picker'
import { describeAssignment, memberLabel, pendingAssignment, scheduledDates, type StaffRow } from './staffing-data'
import styles from './staffing.module.scss'

function shortPeriod(start: string, end: string) {
  if (!start && !end) return t('待排时间')
  const fmt = (iso: string) => iso.length >= 10 ? iso.slice(5).replace('-', '/') : iso
  return `${fmt(start)} → ${fmt(end)}`
}

export function StaffingRow({ row, editable, data, onEdit, personal, versionScoped = false, showDisambiguator = false }: {
  personal?: boolean
  versionScoped?: boolean
  showDisambiguator?: boolean
  row: StaffRow
  editable: boolean
  data: Workspace
  onEdit: (entry: Assignment) => void
}) {
  const { actorId, member, versionId, version, work, assignments, issues } = row
  const [expanded, setExpanded] = useState(false)
  const [issueDate, setIssueDate] = useState('')
  const openRequirement = useWorkspace(s => s.openRequirement)
  const canEdit = editable && member?.enabled && version?.state === 'open'
  const children = work.filter(w => w.parentId).length
  const show = work.length && (expanded || !actorId)
  const versionLabel = version?.name ?? (versionId ? t('版本待核对') : t('待排期'))
  const fullLabel = member ? memberLabel(member) : actorId ? t('待核对 · #{0}', actorId) : t('未指派')
  const displayName = member ? member.displayName : actorId ? t('待核对 · #{0}', actorId) : t('未指派')
  const hasOverload = issues.length > 0

  return (
    <section className={styles.row}>
      <div className={styles.rowGrid}>
        <div className={styles.memberCell}>
          {!personal && (
            <span className={styles.avatar} data-bound={!!member?.userId} aria-hidden="true">
              {member ? actorInitials(member.displayName) : '—'}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="truncate text-[13px] font-medium text-foreground">
                {personal ? versionLabel : displayName}
              </h3>
              {!personal && showDisambiguator && member && (
                <span className="shrink-0 font-mono text-[10.5px] text-muted">#{member.id}</span>
              )}
              {!personal && member && !member.enabled && <span className={styles.tag}>{t('已停用')}</span>}
              {!personal && member && member.enabled && !member.userId && <span className={styles.tag}>{t('占位')}</span>}
            </div>
            {(!versionScoped || version?.state === 'released') && (
              <p className="truncate text-[11px] text-muted">
                {!personal && !versionScoped && versionLabel}
                {version?.state === 'released' && (personal || versionScoped ? t('已发布') : t(' · 已发布'))}
              </p>
            )}
          </div>
        </div>

        <div className={styles.roleCell}>
          {assignments.length ? assignments.map(a => (
            <span key={a.id} className="truncate">{a.role || (personal ? '' : t('职责待定'))}</span>
          )) : (!personal ? <span className="text-muted">—</span> : null)}
        </div>

        <div className={styles.scheduleCell}>
          {assignments.map(a => {
            const load = hasOverload || a.percent > 100 ? 'over' : a.percent >= 100 ? 'full' : 'normal'
            const width = `${Math.min(100, Math.max(a.percent, 0))}%`
            return (
              <Tip key={a.id} content={canEdit ? `${describeAssignment(a)} · ${t('编辑')}` : describeAssignment(a)}><button
                type="button"
                disabled={!canEdit}
                className={styles.segmentBtn}
                aria-label={canEdit ? t('编辑 {0} {1} {2}', fullLabel, version?.name ?? '', describeAssignment(a)) : describeAssignment(a)}
                onClick={() => canEdit && onEdit(a)}
              >
                <span className="shrink-0 whitespace-nowrap font-mono text-[11.5px] tabular-nums">{a.percent ? shortPeriod(a.startDate, a.endDate) : t('待排时间')}</span>
                {a.percent > 0 && (
                  <>
                    <span className={styles.loadTrack} aria-hidden="true">
                      <span className={styles.loadFill} data-load={load} style={{ width }} />
                    </span>
                    <span className={styles.loadPct} data-load={load}>{a.percent}%</span>
                  </>
                )}
                {canEdit && <Pencil aria-hidden="true" className={`${styles.editIcon} size-3`} />}
              </button></Tip>
            )
          })}
          {!assignments.length && <span className="text-muted">{!actorId ? t('待分工') : versionId ? t('已指派未入版') : t('未定版本')}</span>}
          {issues.map(issue => (
            <div key={issue.startDate}>
              <Button type="button" variant="ghost" size="xs" className="-ms-2 h-auto min-h-6 max-w-full flex-wrap text-danger"
                aria-expanded={issueDate === issue.startDate} onClick={() => setIssueDate(d => d === issue.startDate ? '' : issue.startDate)}>
                {issueDate === issue.startDate ? <ChevronDown /> : <ChevronRight />}
                <span>{issue.startDate} {t('至')} {issue.endDate}</span> <span>{t('超配 ·')} {issue.percent}%</span>
              </Button>
              {issueDate === issue.startDate && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {issue.ids.map(id => {
                    const source = data.planning?.assignments.find(a => a.id === id)
                    if (!source) return null
                    const title = data.versions.find(v => v.id === source.versionId)?.name
                    return <Button key={id} type="button" variant="secondary" size="xs" disabled={!canEdit}
                      onClick={() => onEdit(source)}>{canEdit && t('调整 ')}{title} · {source.percent}%</Button>
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className={styles.workCell}>
          {work.length ? (
            <Button type="button" variant="secondary" size="xs" className="h-6 rounded-full px-2.5 text-[11px]"
              disabled={!actorId} aria-expanded={!!show} onClick={() => setExpanded(!expanded)}>
              <span>{work.length - children} {t('主项 ·')} {children} {t('子项')}</span>
              {!!actorId && (show ? <ChevronDown aria-hidden="true" className="size-3" /> : <ChevronRight aria-hidden="true" className="size-3" />)}
            </Button>
          ) : (!personal ? <span className="text-muted">—</span> : null)}
        </div>

        <div className={styles.actionCell}>
          {canEdit && (personal ? (
            <Button type="button" size="xs" variant="outline"
              className="h-7 shrink-0 whitespace-nowrap rounded-full px-2.5 text-xs"
              onClick={() => onEdit({ ...pendingAssignment(versionId, actorId), ...scheduledDates(version) })}>
              <Plus aria-hidden="true" className="size-3.5" />
              <span>{t('新增排期')}</span>
            </Button>
          ) : (
            <Button type="button" size="icon-xs" variant="ghost"
              aria-label={assignments.length ? t('加一段') : t('补排')}
              title={assignments.length ? t('加一段') : t('补排')}
              onClick={() => onEdit({ ...pendingAssignment(versionId, actorId), ...scheduledDates(version) })}>
              <Plus aria-hidden="true" className="size-3.5" />
            </Button>
          ))}
        </div>
      </div>

      <CollapsePanel open={!!show}>
        <div className={styles.workTray}>
          {work.map(item => (
            <Button key={item.id} type="button" variant="ghost" size="xs" className="min-w-0 max-w-full justify-start"
              onClick={() => openRequirement(item.id, item.versionId)}>
              <span className="shrink-0 font-mono text-muted">{item.key}</span>
              <span className="truncate">{item.parentId > 0 && t('子项 · ')}{item.title}</span>
              {!item.assigneeActorId && item.assignee && <span className="truncate text-muted">{item.assignee} {t('· 待核对')}</span>}
              <span className="ms-auto shrink-0 font-mono text-muted">{item.plannedDate || t('未定日期')}</span>
            </Button>
          ))}
        </div>
      </CollapsePanel>
    </section>
  )
}
