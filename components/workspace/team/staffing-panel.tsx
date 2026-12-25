'use client'

import { t } from '@/lib/i18n'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { isTeamAdminRole, useTeamStore } from '@/lib/cloud/team-store'
import type { Assignment } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OptionSelect } from '@/components/ui/option-select'
import { StaffingTableSkeleton } from '../dashboard/dashboard-loading'
import { AssignmentEditor } from './assignment-editor'
import { pendingAssignment, scheduledDates, staffRows, type StaffRow } from './staffing-data'
import { usePageArchetype } from '@/lib/page-archetype'
import { StaffingImport } from './staffing-import'
import { StaffingIslandView } from './staffing-island-view'
import { StaffingMatrix } from './staffing-matrix'
import { StaffingRow } from './staffing-row'
import { StaffingStudioView } from './staffing-studio-view'
import styles from './staffing.module.scss'

const filters: { label: string, test: (row: StaffRow) => boolean }[] = [
  { get label() { return t('全部安排') }, test: () => true },
  { get label() { return t('跨版超配') }, test: row => !!row.issues.length },
  { get label() { return t('待排时间') }, test: row => row.assignments.some(a => !a.percent) },
  { get label() { return t('已排无任务') }, test: row => !row.work.length && row.assignments.some(a => a.percent) },
  { get label() { return t('已指派未入版') }, test: row => !!row.actorId && !!row.versionId && !row.assignments.length },
  { get label() { return t('未指派') }, test: row => !row.actorId },
]

export function StaffingPanel({ versionId = 0, actorId = 0, standalone = false }: { versionId?: number, actorId?: number, standalone?: boolean }) {
  const archetype = usePageArchetype('staffing')
  const data = useWorkspace(s => s.data)
  const { actors, teams, activeTeamId, squads } = useTeamStore()
  const [importing, setImporting] = useState(false)
  const [importVersionId, setImportVersionId] = useState<number>()
  const [editing, setEditing] = useState<Assignment>()
  const [mode, setMode] = useState('0')
  const [query, setQuery] = useState('')
  const [day, setDay] = useState('')
  const [squad, setSquad] = useState('0')
  const [chosen, setChosen] = useState('0')
  const [showReleased, setShowReleased] = useState(false)
  const rows = useMemo(() => data ? staffRows(data, actors, day) : [], [data, actors, day])
  const namesakes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const a of actors) counts.set(a.displayName, (counts.get(a.displayName) ?? 0) + 1)
    return new Set([...counts.entries()].filter(([, n]) => n > 1).map(([name]) => name))
  }, [actors])
  if (!data) return <StaffingTableSkeleton />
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
  const versionScoped = selected > 0 && !actorId
  const scheduledPcts = visible.flatMap(r => r.assignments.filter(a => a.percent > 0).map(a => a.percent))
  const avgLoad = scheduledPcts.length ? Math.round(scheduledPcts.reduce((s, n) => s + n, 0) / scheduledPcts.length) : 0
  const overloadCount = visible.reduce((sum, r) => sum + r.issues.length, 0)
  const importTarget = (importVersionId ? data.versions.find(v => v.id === importVersionId) : undefined) ?? version
  const splitReleased = Boolean(actorId) && !selected
  const activeRows = splitReleased ? visible.filter(r => r.version?.state !== 'released') : visible
  const releasedRows = splitReleased ? visible.filter(r => r.version?.state === 'released') : []

  if (standalone && !versionId && !actorId) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        {archetype === 'island' ? (
          <StaffingIslandView
            data={data} rows={rows} actors={actors} squads={squads} editable={editable}
            onEdit={setEditing} onImport={v => { setImportVersionId(v.id); setImporting(true) }}
          />
        ) : (
          <StaffingStudioView
            data={data} rows={rows} actors={actors} squads={squads} editable={editable} namesakes={namesakes}
            onEdit={setEditing} onImport={v => { setImportVersionId(v.id); setImporting(true) }}
          />
        )}
        {importing && importTarget && <StaffingImport version={importTarget} data={data} onClose={() => setImporting(false)} />}
        {editing && editable && <AssignmentEditor initial={editing} data={data} onClose={() => setEditing(undefined)} />}
      </div>
    )
  }

  return (
    <section aria-label={t('人员投入')} className="@container space-y-2.5 pt-2">
      <div className={styles.toolbar}>
        <div className={styles.toolbarLeft}>
          {!actorId && <Input type="search" placeholder={t('姓名、编号、职责')} aria-label={t('搜索人员投入')} className="w-44"
            value={query} onChange={e => setQuery(e.target.value)} />}
          {!versionId && <OptionSelect aria-label={t('按参与版本筛选')} className="w-36" value={chosen} onChange={setChosen}
            options={[{ label: t('全部版本'), value: '0' }, ...data.versions.map(v => ({ label: v.name, value: String(v.id) }))]} />}
          {!actorId && squads.length > 0 && <OptionSelect aria-label={t('按小队筛选投入')} className="w-32" value={squad} onChange={setSquad}
            options={[{ label: t('全部小队'), value: '0' }, ...squads.map(s => ({ label: s.name, value: String(s.id) }))]} />}
          <OptionSelect aria-label={t('按投入状态筛选')} className="w-32" value={mode} onChange={setMode}
            options={filters.map((f, i) => ({ label: f.label, value: String(i) }))} />
          <Input type="date" aria-label={t('按参与日期筛选')} className="w-36" value={day} onChange={e => setDay(e.target.value)} />
          {filtered && <Button type="button" variant="ghost" size="xs" className="h-7 rounded-full" onClick={() => {
            setMode('0'); setDay(''); setQuery(''); setSquad('0'); setChosen('0')
          }}>{t('清除筛选')}</Button>}
        </div>
        <div className={styles.toolbarRight}>
          {visible.length > 0 && versionScoped && (
            <span className={styles.kpiSummary}>
              <span>{t('{0} 位成员', visible.length)}</span>
              {scheduledPcts.length > 0 && <span>· {t('平均负荷 {0}%', avgLoad)}</span>}
              <span className={overloadCount > 0 ? styles.kpiDanger : undefined}>
                · {overloadCount > 0 ? t('{0} 处超配', overloadCount) : t('0 超配')}
              </span>
            </span>
          )}
          {canAdd && selected > 0 && !actorId && (
            <Button type="button" variant="outline" size="xs" className="h-7 rounded-full px-3"
              onClick={() => setImporting(true)}>{t('从小队带入')}</Button>
          )}
          {canAdd && (
            <Button type="button" size="xs" className="h-7 rounded-full px-3" onClick={() => setEditing({
              ...pendingAssignment(selected, actorId), ...scheduledDates(version),
            })}><Plus aria-hidden="true" className="size-3.5" />{t('添加安排')}</Button>
          )}
        </div>
      </div>

      {!selected && !actorId ? (
        <StaffingMatrix rows={visible} includeEmpty={!filtered} data={data} editable={editable} onEdit={setEditing} />
      ) : (
        <div className={styles.tableCard}>
          {visible.length > 0 && (
            <div className={styles.tableHeader} aria-hidden="true">
              <span>{t('成员')}</span>
              <span>{t('职责')}</span>
              <span>{t('投入时段与负荷')}</span>
              <span>{t('版本待办')}</span>
              <span className="text-end">{t('加段')}</span>
            </div>
          )}
          <div className="divide-y divide-separator">
            {activeRows.map(row => (
              <StaffingRow
                personal={!!actorId}
                versionScoped={versionScoped}
                showDisambiguator={!!row.member && namesakes.has(row.member.displayName)}
                key={`${row.actorId}:${row.versionId}`}
                data={data}
                row={row}
                editable={editable}
                onEdit={setEditing}
              />
            ))}
          </div>
          {releasedRows.length > 0 && (
            <div className="border-t border-separator">
              <button
                type="button"
                aria-expanded={showReleased}
                className="flex w-full items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-muted transition-colors hover:bg-[var(--surface-row-hover)] hover:text-foreground"
                onClick={() => setShowReleased(prev => !prev)}
              >
                {showReleased ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
                <span>{t('已发布版本 ({0})', releasedRows.length)}</span>
              </button>
              {showReleased && (
                <div className="divide-y divide-separator border-t border-separator">
                  {releasedRows.map(row => (
                    <StaffingRow
                      personal={!!actorId}
                      versionScoped={versionScoped}
                      showDisambiguator={!!row.member && namesakes.has(row.member.displayName)}
                      key={`${row.actorId}:${row.versionId}`}
                      data={data}
                      row={row}
                      editable={editable}
                      onEdit={setEditing}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
          {!activeRows.length && !releasedRows.length && <p className="p-4 text-sm text-muted">
            {filtered ? t('没有匹配的安排') : t('暂无人员安排')}
            {!data.versions.length && t('，创建版本后可以排人。')}
          </p>}
        </div>
      )}
      {importing && canAdd && version && <StaffingImport version={version} data={data} onClose={() => setImporting(false)} />}
      {editing && editable && <AssignmentEditor initial={editing} data={data} onClose={() => setEditing(undefined)} />}
    </section>
  )
}
