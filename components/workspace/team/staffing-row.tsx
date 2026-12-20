'use client'

import { t } from '../../../lib/i18n'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Workspace } from '../../../lib/mygo'
import type { Assignment } from '../../../lib/planning/types'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import { describeAssignment, memberLabel, pendingAssignment, scheduledDates, type StaffRow } from './staffing-data'

export function StaffingRow({ row, editable, data, onEdit, personal }: {
  personal?: boolean, row: StaffRow, editable: boolean, data: Workspace, onEdit: (entry: Assignment) => void
}) {
  const { actorId, member, versionId, version, work, assignments, issues } = row
  const [expanded, setExpanded] = useState(false)
  const [issueDate, setIssueDate] = useState('')
  const openRequirement = useWorkspace(s => s.openRequirement)
  const canEdit = editable && member?.enabled && version?.state === 'open'
  const children = work.filter(w => w.parentId).length
  const show = work.length && (expanded || !actorId)
  const versionLabel = version?.name ?? (versionId ? t('版本待核对') : t('待排期'))
  const label = member ? memberLabel(member) : actorId ? t('待核对 · #{0}', actorId) : t('未指派')
  return (
    <section className="space-y-2 px-3 py-3 text-xs">
      <div className="grid min-w-0 items-start gap-2 @min-[45rem]:grid-cols-[minmax(10rem,1fr)_minmax(16rem,2fr)_auto]">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-medium wrap-anywhere">{personal ? versionLabel : label}</h3>
          <p className="wrap-anywhere text-muted">
            {!personal && versionLabel}
            {version?.state === 'released' && (personal ? t('已发布') : t(' · 已发布'))}
          </p>
        </div>
        <div className="min-w-0 space-y-1">
          {assignments.map(a => (
            <div key={a.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="wrap-anywhere">{a.role || t('职责待定')}</span>
              <span className="tabular-nums text-muted">{describeAssignment(a)}</span>
              {canEdit && <Button type="button" variant="outline" size="xs" aria-label={t('编辑 {0} {1} {2}', label, version.name, describeAssignment(a))}
                onClick={() => onEdit(a)}>{t('编辑')}</Button>}
            </div>
          ))}
          {!assignments.length && <p className="text-muted">{!actorId ? t('待分工') : versionId ? t('已指派未入版') : t('未定版本')}</p>}
          {issues.map(issue => (
            <div key={issue.startDate}>
              <Button type="button" variant="ghost" size="xs" className="-ms-2 h-auto min-h-7 max-w-full flex-wrap text-danger"
                aria-expanded={issueDate === issue.startDate} onClick={() => setIssueDate(d => d === issue.startDate ? '' : issue.startDate)}>
                {issueDate === issue.startDate ? <ChevronDown /> : <ChevronRight />}
                <span>{issue.startDate} {t('至')} {issue.endDate}</span> <span>{t('超配 ·')} {issue.percent}%</span>
              </Button>
              {issueDate === issue.startDate && (
                <div className="flex flex-wrap gap-1">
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
        <div className="flex flex-wrap items-center gap-1 @min-[45rem]:justify-end">
          {work.length ? (
            <Button type="button" variant="ghost" size="xs" disabled={!actorId} aria-expanded={!!show}
              onClick={() => setExpanded(!expanded)}>
              {work.length - children} {t('主项 ·')} {children} {t('子项')}
              {!!actorId && (show ? <ChevronDown /> : <ChevronRight />)}
            </Button>
          ) : <span className="text-muted">{t('暂无待办')}</span>}
          {canEdit && (
            <Button type="button" size="xs" variant="secondary"
              onClick={() => onEdit({ ...pendingAssignment(versionId, actorId), ...scheduledDates(version) })}>
              <Plus />{assignments.length ? t('加一段') : t('补排')}
            </Button>
          )}
        </div>
      </div>
      {!!show && (
        <div className="grid min-w-0 gap-1">
          {work.map(item => (
            <Button key={item.id} type="button" variant="ghost" size="xs" className="min-w-0 max-w-full justify-start"
              onClick={() => openRequirement(item.id, item.versionId)}>
              <span className="shrink-0 font-mono text-muted">{item.key}</span>
              <span className="truncate">{item.parentId > 0 && t('子项 · ')}{item.title}</span>
              {!item.assigneeActorId && item.assignee && <span className="truncate text-muted">{item.assignee} {t('· 待核对')}</span>}
              <span className="shrink-0 text-muted">{item.plannedDate || t('未定日期')}</span>
            </Button>
          ))}
        </div>
      )}
    </section>
  )
}
