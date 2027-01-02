'use client'

import { t } from '@/lib/i18n'
import { useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Workspace } from '@/lib/mygo'
import type { Assignment } from '@/lib/planning/types'
import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tip'
import { PlanningMatrix } from '../shared/planning-matrix'
import { Card } from '@/components/ui/card'
import styles from '../direction/scope.module.scss'
import { describeAssignment, memberLabel, pendingAssignment, scheduledDates, type StaffRow } from './staffing-data'
import { StaffingRow } from './staffing-row'

function interval(start: string, end: string) {
  const range = start.slice(0, 4) === end.slice(0, 4)
  const short = (value: string) => value.slice(5).replace('-', '/')
  return range ? start.slice(0, 4) + ' · ' + short(start) + ' – ' + short(end) : start + ' – ' + end
}

function Summary({ row }: { row: StaffRow }) {
  return (
    <span className="grid min-w-0 gap-0.5 wrap-anywhere whitespace-normal">
      {row.assignments.map(a => (
        <Tip key={a.id} content={describeAssignment(a)}><span className="grid gap-0.5 tabular-nums">
          <span className="flex flex-wrap items-baseline gap-x-1.5">
            {a.role && <span>{a.role}</span>}
            <span className="font-semibold">{a.percent ? a.percent + '%' : t('待排时间')}</span>
          </span>
          {a.percent > 0 && <span className="text-muted">{interval(a.startDate, a.endDate)}</span>}
        </span></Tip>
      ))}
      {row.work.length > 0 && <span className="text-muted">
        {!row.actorId ? t('未指派 · ') : !row.assignments.length && row.versionId > 0 ? t('已指派未入版 · ') : ''}
        {row.work.length} {t('项待办')}
      </span>}
      {row.issues.map(c => (
        <span key={c.startDate} className="text-danger">{interval(c.startDate, c.endDate)} {t('· 超配')} {c.percent}%</span>
      ))}
    </span>
  )
}

export function StaffingMatrix({ data, rows, includeEmpty, editable, onEdit }: {
  data: Workspace, rows: StaffRow[], includeEmpty: boolean, editable: boolean, onEdit: (assignment: Assignment) => void
}) {
  const actors = useTeamStore(s => s.actors)
  const [selected, setSelected] = useState('')
  const [limit, setLimit] = useState(20)
  const cells = new Map(rows.map(r => [`${r.actorId}:${r.versionId}`, r]))
  const people = new Map(rows.map(r => [r.actorId, r.member]))
  const columns = new Map(rows.map(r => [r.versionId, r.version]))
  if (includeEmpty) {
    for (const actor of actors) if (actor.kind === 'human' && actor.enabled) people.set(actor.id, actor)
    for (const version of data.versions) columns.set(version.id, version)
  }
  const ordered = [...columns].sort(([, a], [, b]) => (a?.sortOrder ?? 0) - (b?.sortOrder ?? 0))
  const active = cells.get(selected)
  const ids = [...people.keys()].sort((a, b) => a - b)
  const titles = ordered.map(([id, v]) => v?.name || (id ? t('待核对 #{0}', id) : t('待排期')))

  if (!columns.size || !people.size) return <p className="py-4 text-sm text-muted">
    {!data.versions.length && includeEmpty ? t('创建版本后可安排人员投入。') : t('没有匹配的安排')}
  </p>

  const detail = active && (
    <Card key={selected} variant="default" className="gap-0 border p-0">
      <StaffingRow row={active} data={data} editable={editable} onEdit={onEdit} />
    </Card>
  )
  return (
    <PlanningMatrix selection={selected} detail={detail}>{inline => (
      <>
        <table aria-label={t('成员与版本投入')} className={styles.matrix}>
          <thead>
            <tr>
              <th scope="col">{t('成员')}</th>
              {ordered.map(([id, v], index) => (
                <th scope="col" key={id}>{titles[index]}{v?.state === 'released' && t(' · 已发布')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ids.slice(0, limit).map(actorId => {
              const member = people.get(actorId)
              const label = member ? memberLabel(member) : actorId ? t('待核对 #{0}', actorId) : t('未指派')
              return (
                <tr key={actorId}>
                  <th scope="row">{label}</th>
                  {ordered.map(([id, v], index) => {
                    const key = actorId + ':' + id
                    const row = cells.get(key)
                    const canAdd = editable && includeEmpty && member?.enabled && v?.state === 'open'
                    const title = titles[index]
                    return (
                      <td key={key}>
                        {row || canAdd ? (
                          <Button type="button" className={styles.entry} variant={key === selected ? 'secondary' : 'ghost'}
                            aria-expanded={row ? key === selected : undefined}
                            aria-description={row?.assignments.map(describeAssignment).join('，') || undefined}
                            aria-label={`${label} × ${title} · ${row ? t('查看安排') : t('添加安排')}`}
                            onClick={() => row ? setSelected(selected === key ? '' : key)
                              : onEdit({ ...pendingAssignment(id, actorId), ...scheduledDates(v) })}>
                            <span className={styles.mobileLabel}>{title}</span>
                            {row ? <Summary row={row} /> : <span className="text-muted">{t('添加安排')}</span>}
                          </Button>
                        ) : (
                          <span className="flex items-center gap-1.5 px-2 py-1 text-muted">
                            <span className={styles.mobileLabel}>{title}</span>—
                          </span>
                        )}
                        {selected === key && inline}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
        {limit < ids.length && (
          <Button type="button" size="xs" variant="ghost" onClick={() => setLimit(n => n + 20)}>
            {t('更多成员（还有')} {ids.length - limit} {t('人）')}
          </Button>
        )}
      </>
    )}</PlanningMatrix>
  )
}
