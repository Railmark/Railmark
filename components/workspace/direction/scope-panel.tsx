'use client'

import { t } from '@/lib/i18n'
import { useLocale } from '@/lib/i18n/use-locale'
import { Plus, Table2, X } from 'lucide-react'
import { memo, useMemo, useState, type ReactNode } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import type { Goal, Line } from '@/lib/planning/types'
import { dashboardVersions, isVersionSortMode } from '@/lib/version-order'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { ActorPicker } from '../shared/actor-picker'
import { useAsyncAction } from '../shared/use-async-action'
import { PlanningMatrix } from '../shared/planning-matrix'
import { DirectionDot } from '../shared/direction-badge'
import { scopeKey } from '@/lib/cloud/scope'
import { cellKey, sameGoal, useGoalDrafts } from './use-goal-drafts'
import { GoalEditor } from './goal-editor'
import { ReloadPlanning } from './reload-planning'
import { LoadingSwap } from '../shared/loading-swap'
import { ScopeMatrixSkeleton } from '../dashboard/dashboard-loading'
import { ScopeSummary } from './scope-summary'
import { ScopeItems } from './scope-items'
import styles from './scope.module.scss'

interface ScopeProps {
  versionId?: number
  lineId?: number
  onCreate: (direction: string, versionId?: number) => void
  onOpen?: (requirement: Requirement) => void
}

type ScopeRow = Pick<Line, 'id' | 'name'> & Partial<Pick<Line, 'tone' | 'archivedAt'>> & { issueOnly?: boolean }

interface Cell {
  line: ScopeRow
  version?: Version
  goal?: Goal
  key: string
  label: string
  items: Requirement[]
}

function buildScope(data: Workspace, lineId?: number, versionId?: number) {
  const planning = data.planning!
  const versions = dashboardVersions(data.versions, isVersionSortMode(data.versionSortMode) ? data.versionSortMode : 'custom')
  const columns = [undefined, ...versions.filter(v => !versionId || v.id === versionId)]
  const goals = new Map(planning.goals.map(goal => [cellKey(goal.businessLineId, goal.versionId), goal]))
  const buckets = Map.groupBy(data.requirements, req => cellKey(req.businessLineId ?? 0, req.versionId))
  const lines: ScopeRow[] = planning.lines.filter(line => !lineId || line.id === lineId)
  if (!lineId) {
    const known = new Set(lines.map(line => line.id))
    for (const item of data.requirements) {
      const id = item.businessLineId ?? 0
      if (known.has(id) || (versionId && item.versionId && versionId !== item.versionId)) continue
      known.add(id)
      lines.push({ id, name: id ? t('待核对 #{0}', id) : t('未归属'), issueOnly: true })
    }
  }
  const cells = new Map<string, Cell>()
  for (const line of lines) {
    for (const version of columns) {
      const key = cellKey(line.id, version?.id ?? 0)
      const label = `${line.name} × ${version?.name ?? t('待排期')}`
      cells.set(key, { line, version, label, key, goal: goals.get(key), items: buckets.get(key) ?? [] })
    }
  }
  return { lines, columns, cells }
}

export function ScopePanel(props: ScopeProps) {
  const data = useWorkspace(state => state.data)
  const workspace = useTeamStore(scopeKey)
  return <LoadingSwap loading={!data?.planning} fallback={<ScopeMatrixSkeleton />}>
    {data?.planning && <ScopeTable key={workspace + ':' + cellKey(props.lineId ?? 0, props.versionId ?? 0)} {...props} data={data} />}
  </LoadingSwap>
}

function ScopeTable({ data, versionId, lineId, onCreate, onOpen }: ScopeProps & { data: Workspace }) {
  const [expanded, setExpanded] = useState(false)
  const [selection, setSelection] = useState('')
  const { drafts, update } = useGoalDrafts()
  const scope = useMemo(() => buildScope(data, expanded ? undefined : lineId,
    expanded ? undefined : versionId), [data, expanded, lineId, versionId])
  const actors = useTeamStore(state => state.actors)
  const names = useMemo(() => new Map(actors.map(actor => [actor.id, actor.displayName])), [actors])
  const cell = scope.cells.get(selection)
  const canManage = useTeamStore(state => state.teams.find(team => team.id === state.activeTeamId)?.role !== 'member')
  const unsaved = useMemo(() => {
    const keys = new Set<string>()
    if (canManage) for (const [key, draft] of Object.entries(drafts)) {
      const entry = scope.cells.get(key)
      if (entry && !sameGoal(entry.goal, draft)) keys.add(key)
    }
    return keys
  }, [scope, drafts, canManage])
  const owner = useAsyncAction()
  const version = data.versions.find(item => item.id === versionId)
  const readOnly = Boolean(cell?.line.archivedAt || cell?.version?.state === 'released' ||
    (cell?.line.id && cell.line.issueOnly))

  const detail = cell && (
    <div className="space-y-2 border-b border-separator py-2" key={cell.key}>
      <header className="flex flex-wrap items-center gap-1">
        <h3 className="me-auto text-sm font-medium wrap-anywhere">{cell.label}</h3>
        {!readOnly && (
          <Button type="button" variant="outline" size="xs" aria-label={t('在{0}新建需求', cell.label)}
            onClick={() => onCreate(cell.line.id ? cell.line.name : '', cell.version?.id ?? 0)}>
            <Plus />{t('新建需求')}
          </Button>
        )}
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('收起明细')} onClick={() => setSelection('')}><X /></Button>
      </header>
      {cell.version && !cell.line.issueOnly && !readOnly && canManage ? (
        <GoalEditor current={cell.goal} empty={!cell.items.length}
          draft={unsaved.has(cell.key) ? drafts[cell.key] : { original: cell.goal, businessLineId: cell.line.id, versionId: cell.version.id,
            goal: cell.goal?.goal ?? '', ownerId: cell.goal?.ownerId ?? 0, revision: data.planning!.revision }}
          onChange={next => update(cell.key, next)} />
      ) : cell.goal?.goal && <p className="text-sm wrap-anywhere">{cell.goal.goal}</p>}
      <ScopeItems data={data} items={cell.items} onOpen={onOpen} readOnly={readOnly}
        target={cell.version ? 0 : version?.state === 'open' ? version.id : undefined} />
    </div>
  )

  return (
    <section className={styles.scope} aria-label={t('业务线版本规划')}>
      <div className="flex flex-wrap items-center justify-between gap-1 py-1.5">
        <h2 className="text-sm font-semibold">{t('版本目标与范围')}</h2>
        {version && (
          <div className="me-auto flex min-w-0 items-center gap-2 sm:ms-3">
            <span className="shrink-0 text-xs text-muted">{t('版本负责人')}</span>
            <ActorPicker humansOnly compact actorId={version.ownerId}
              value={version.ownerId ? names.get(version.ownerId) ?? t('待核对') : ''}
              disabled={!canManage || version.state !== 'open' || owner.busy}
              onChange={(_, ownerId) => void owner.run(() => plan({ kind: 'version', version: { ...version, ownerId } },
                data.planning!.revision))} />
          </div>
        )}
        <Button type="button" variant={expanded ? 'secondary' : 'ghost'} size="xs" aria-pressed={expanded}
          onClick={() => setExpanded(!expanded)}>
          <Table2 />{expanded ? (lineId ? t('仅本业务线') : t('仅本版本')) : t('全部规划')}
        </Button>
      </div>
      <ErrorLine message={owner.error} />
      {owner.error && <ReloadPlanning />}
      <ScopeGrid unsaved={unsaved} scope={scope} names={names} selection={selection} onSelect={setSelection}
        detail={detail} />
    </section>
  )
}

const ScopeGrid = memo(function ScopeGrid({ scope, names, selection, onSelect, unsaved, detail }: {
  detail: ReactNode
  unsaved: Set<string>
  scope: ReturnType<typeof buildScope>
  names: Map<number, string>
  selection: string
  onSelect: (key: string) => void
}) {
  useLocale()
  const { lines, cells, columns } = scope
  if (!lines.length) return <p className="py-3 text-sm text-muted">{t('尚无业务线，请先在侧栏创建。')}</p>
  return (
    <PlanningMatrix selection={selection} detail={detail}>{inline => (
      <table className={styles.matrix} aria-label={t('业务线与版本')}>
        <thead>
          <tr>
            <th scope="col">{t('业务线')}</th>
            {columns.map(v => (
              <th key={v?.id ?? 0} scope="col">{v?.name ?? t('待排期')}{v?.state === 'released' && t(' · 已发布')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map(line => (
            <tr key={line.id}>
              <th scope="row">
                <div className="flex items-center gap-1.5">
                  <DirectionDot direction={line.issueOnly ? '' : line.name} toneId={line.tone} />
                  <span>{line.name}{line.archivedAt && t(' · 已归档')}</span>
                </div>
              </th>
              {columns.map(version => {
                const entry = cells.get(cellKey(line.id, version?.id ?? 0))!
                const active = entry.key === selection
                return (
                  <td key={entry.key}>
                    <Button type="button" variant={active ? 'secondary' : 'ghost'} aria-label={entry.label}
                      aria-description={unsaved.has(entry.key) ? t('目标未保存') : undefined}
                      aria-expanded={active} className={styles.entry} onClick={() => onSelect(active ? '' : entry.key)}>
                      <span className={styles.mobileLabel}>{version?.name ?? t('待排期')}</span>
                      <ScopeSummary unsaved={unsaved.has(entry.key)} issueOnly={entry.line.issueOnly} items={entry.items} goal={entry.goal} waiting={!version}
                        owner={names.get(entry.goal?.ownerId ?? 0) ?? t('待核对')} />
                    </Button>
                    {active && inline}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    )}</PlanningMatrix>
  )
})
