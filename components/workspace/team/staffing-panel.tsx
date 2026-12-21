'use client'

import { t } from '@/lib/i18n'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { Assignment } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { AssignmentEditor } from './assignment-editor'
import { pendingAssignment, scheduledDates, staffRows, type StaffRow } from './staffing-data'
import { StaffingImport } from './staffing-import'
import { StaffingMatrix } from './staffing-matrix'
import { StaffingRow } from './staffing-row'
import styles from './team-members.module.scss'

const filters: { label: string, test: (row: StaffRow) => boolean }[] = [
  { get label() { return t('全部安排') }, test: () => true },
  { get label() { return t('跨版超配') }, test: row => !!row.issues.length },
  { get label() { return t('待排时间') }, test: row => row.assignments.some(a => !a.percent) },
  { get label() { return t('已排无任务') }, test: row => !row.work.length && row.assignments.some(a => a.percent) },
  { get label() { return t('已指派未入版') }, test: row => !!row.actorId && !!row.versionId && !row.assignments.length },
  { get label() { return t('未指派') }, test: row => !row.actorId },
]

export function StaffingPanel({ versionId = 0, actorId = 0 }: { versionId?: number, actorId?: number }) {
  const data = useWorkspace(s => s.data)
  const { actors, teams, activeTeamId, squads } = useTeamStore()
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<Assignment>()
  const [mode, setMode] = useState('0')
  const [query, setQuery] = useState('')
  const [day, setDay] = useState('')
  const [squad, setSquad] = useState('0')
  const [chosen, setChosen] = useState('0')
  const rows = useMemo(() => data ? staffRows(data, actors, day) : [], [data, actors, day])
  if (!data) return null
  const selected = versionId || Number(chosen)
  const version = data.versions.find(v => v.id === selected)
  const editable = isTeamAdminRole(teams.find(t => t.id === activeTeamId)?.role)
  const canAdd = editable && (selected ? version?.state === 'open' : data.versions.some(v => v.state === 'open'))
  const group = squads.find(s => s.id === Number(squad))
  const visible = rows.filter(r => {
    if ((selected && r.versionId !== selected) || (actorId && r.actorId !== actorId)) return false
    if (day && !r.assignments.length) return false
    if (group && !group.actorIds.includes(r.actorId)) return false
    if (query && ![r.member?.displayName, r.member?.email, r.actorId, ...r.assignments.map(a => a.role)]
      .join(' ').toLowerCase().includes(query.trim().toLowerCase())) return false
    return filters[Number(mode)].test(r)
  })
  const filtered = mode !== '0' || day || query || group || chosen !== '0'

  return (
    <section aria-label={t('人员投入')} className="@container space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!actorId && <Input type="search" placeholder={t('姓名、编号、职责')} aria-label={t('搜索人员投入')} className="w-44"
          value={query} onChange={e => setQuery(e.target.value)} />}
        {!versionId && <OptionSelect aria-label={t('按参与版本筛选')} className="w-36" value={chosen} onChange={setChosen}
          options={[{ label: t('全部版本'), value: '0' }, ...data.versions.map(v => ({ label: v.name, value: String(v.id) }))]} />}
        {!actorId && squads.length > 0 && <OptionSelect aria-label={t('按小队筛选投入')} className="w-36" value={squad} onChange={setSquad}
          options={[{ label: t('全部小队'), value: '0' }, ...squads.map(s => ({ label: s.name, value: String(s.id) }))]} />}
        <OptionSelect aria-label={t('按投入状态筛选')} className="w-36" value={mode} onChange={setMode}
          options={filters.map((f, i) => ({ label: f.label, value: String(i) }))} />
        <Input type="date" aria-label={t('按参与日期筛选')} className="w-40" value={day} onChange={e => setDay(e.target.value)} />
        {filtered && <Button type="button" variant="ghost" size="xs" onClick={() => {
          setMode('0'); setDay(''); setQuery(''); setSquad('0'); setChosen('0')
        }}>{t('清除筛选')}</Button>}
        {canAdd && selected > 0 && !actorId && <Button type="button" variant="outline" size="sm" className="ms-auto"
          onClick={() => setImporting(true)}>{t('从小队带入')}</Button>}
        {canAdd && <Button type="button" size="sm" className={selected && !actorId ? '' : 'ms-auto'} onClick={() => setEditing({
          ...pendingAssignment(selected, actorId), ...scheduledDates(version),
        })}><Plus />{t('添加安排')}</Button>}
      </div>
      {!selected && !actorId ? (
        <StaffingMatrix rows={visible} includeEmpty={!filtered} data={data} editable={editable} onEdit={setEditing} />
      ) : (
        <Card variant="default" className={`${styles.directoryCard} gap-0 divide-y divide-border overflow-hidden border p-0`}>
          {visible.map(row => (
            <StaffingRow personal={!!actorId} key={`${row.actorId}:${row.versionId}`} data={data} row={row} editable={editable} onEdit={setEditing} />
          ))}
          {!visible.length && <p className="p-4 text-sm text-muted">
            {filtered ? t('没有匹配的安排') : t('暂无人员安排')}
            {!data.versions.length && t('，创建版本后可以排人。')}
          </p>}
        </Card>
      )}
      {importing && canAdd && version && <StaffingImport version={version} data={data} onClose={() => setImporting(false)} />}
      {editing && editable && <AssignmentEditor initial={editing} data={data} onClose={() => setEditing(undefined)} />}
    </section>
  )
}
