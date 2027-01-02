'use client'

import { t } from '@/lib/i18n'
import { format } from 'date-fns'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { deriveBusinessLines, UNASSIGNED_DIRECTION, useBusinessLines } from '@/lib/business-lines'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement, Workspace } from '@/lib/mygo'
import { resolveOnboardingMode, useColdStartStore } from '@/lib/onboarding/cold-start-store'
import type { TeamView } from '@/lib/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import { TabStage } from '@/components/ui/view-transition'
import { DashboardToolbar } from './dashboard-business-directory'
import { DashboardContextRail } from './dashboard-context-rail'
import { boardData, needsAttention, type BoardView, type HealthFilter, type Preview } from './dashboard-data'
import { DashboardDemoView } from './dashboard-demo-view'
import { DashboardEmptyState } from './dashboard-empty-state'
import { DashboardOnboarding } from './dashboard-onboarding'
import { DashboardGroupedStream } from './dashboard-grouped-stream'
import { readDashboardView, useDashboardKey } from './dashboard-preference'
import { DashboardPreview } from './dashboard-preview'
import { DashboardRisks } from './dashboard-risks'
import { DashboardSchedule } from './dashboard-schedule'
import { DashboardVersions } from './dashboard-versions'
import emptyStyles from './dashboard-empty.module.scss'
import styles from './dashboard.module.scss'
import stream from './dashboard-stream.module.scss'

interface DashboardProps {
  data: Workspace
  session?: RefObject<DashboardSession | null>
  onCreate: () => void
  onCreateDirection?: () => void
  onCreateRequirement?: () => void
  onVersion: (id: number) => void
  onDirection?: (direction: string) => void
  onRequirement?: (requirement: Requirement) => void
  onProjects: () => void
  onProject: (id: number) => void
  onPickProject?: () => void
  onTeamSection?: (section: TeamView) => void
}

export interface DashboardSession {
  key: string
  view: BoardView
  direction: string
  status: HealthFilter
  month: string
  selected: number
  expanded: boolean
  ongoing: boolean
  archived: boolean
  byDate: boolean
  riskOpen: boolean
  selectedDirection: string
}

function initial(key: string): DashboardSession {
  const view = readDashboardView(key)
  return {
    key, view, direction: '', status: 'all', month: '', selected: 0, expanded: true, ongoing: true, archived: false, byDate: false,
    riskOpen: typeof window !== 'undefined' && window.innerWidth > 880, selectedDirection: '',
  }
}

function useToday() {
  const [today, setToday] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  useEffect(() => {
    const update = () => setToday(format(new Date(), 'yyyy-MM-dd'))
    const interval = window.setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return today
}

export function Dashboard(props: DashboardProps) {
  const key = useDashboardKey()
  return <Workbench {...props} key={key} storageKey={key} />
}

function Workbench({ data, session, storageKey, onCreate, onCreateDirection, onCreateRequirement, onVersion, onDirection,
  onRequirement, onProjects, onProject, onPickProject, onTeamSection }: DashboardProps & { storageKey: string }) {
  const today = useToday()
  const [state, setState] = useState(() => session?.current?.key === storageKey ? session.current : initial(storageKey))
  const { view, status, byDate, expanded } = state
  const month = state.month || today.slice(0, 7)
  const [target, setTarget] = useState<Preview>()
  const [focusRequest, setFocusRequest] = useState(0)
  const board = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLElement>(null)
  const catalog = useBusinessLines(s => s.catalog)
  const canManage = useTeamStore(s => s.teams.find(t => t.id === s.activeTeamId)?.role !== 'member')
  const onboardingDismissed = useColdStartStore(s => s.dismissed)
  const demoActive = useColdStartStore(s => s.demoActive)
  const restoreOnboarding = useColdStartStore(s => s.restore)
  const onboardingMode = resolveOnboardingMode({ dismissed: onboardingDismissed, demoActive }, data.versions.length)
  const names = useMemo(() => {
    const { lines, unassignedCount } = deriveBusinessLines(data.requirements, catalog)
    const result = lines.map(l => l.name)
    if (unassignedCount) result.push(UNASSIGNED_DIRECTION)
    return result
  }, [data.requirements, catalog])
  const direction = names.includes(state.direction) ? state.direction : ''
  const model = useMemo(() => boardData(data, direction, status), [data, direction, status])
  const { rows, groups } = model
  const selected = rows.find(r => r.version.id === state.selected)?.version.id ?? rows[0]?.version.id ?? 0
  const active = target?.direction ? groups.get(target.direction) : rows
  const row = active?.find(r => r.version.id === target?.versionId)
  // Filtering changes the contents of the risk area, never its layout.
  const riskCount = data.versions.filter(version => needsAttention({ version })).length
  const showRiskArea = riskCount > 0 && status !== 'released'
  const showRisks = showRiskArea && state.riskOpen

  useLayoutEffect(() => {
    if (session) session.current = state
  }, [state, session])
  useEffect(() => {
    if (direction !== state.direction) setState(prev => ({ ...prev, direction }))
  }, [direction, state.direction])
  useLayoutEffect(() => {
    if (!focusRequest) return
    const button = board.current?.querySelector<HTMLElement>(`[data-version="${selected}"]`)
    if (!button) return
    button.focus({ preventScroll: true })
    // A risk card or the destination group can still be changing the row's position.
    const folds = workspace.current?.getAnimations({ subtree: true }).filter(animation =>
      'transitionProperty' in animation && animation.transitionProperty === 'grid-template-rows') ?? []
    let canceled = false
    function reveal() {
      if (!canceled && document.activeElement === button) button?.scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    if (folds.length) void Promise.allSettled(folds.map(animation => animation.finished)).then(reveal)
    else reveal()
    return () => { canceled = true }
  }, [focusRequest])

  function update(patch: Partial<DashboardSession>) {
    setState(prev => ({ ...prev, ...patch }))
  }

  function scrollToTop() {
    workspace.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 })
  }
  function changeView(next: BoardView, id?: number) {
    if (view !== next) scrollToTop()
    const version = rows.find(r => r.version.id === (id ?? selected))?.version
    const date = version?.releaseDate || version?.startDate
    const outsideMonth = date && ((version?.startDate || date).slice(0, 7) > month || date.slice(0, 7) < month)
    update({
      view: next, expanded: true,
      ...(id !== undefined && { selected: id, selectedDirection: '' }),
      ongoing: state.ongoing || (next === 'list' && version?.state === 'open'),
      archived: state.archived || (next === 'list' && version?.state === 'released'),
      month: next === 'schedule' && outsideMonth ? date.slice(0, 7) : state.month,
    })
    try { localStorage.setItem(storageKey, next) } catch { /* In-memory selection remains usable. */ }
  }

  function locate(id: number, next: BoardView = view) {
    // Empty versions have no business lane to focus.
    if (next === 'business' && !rows.find(row => row.version.id === id)?.total) next = 'list'
    changeView(next, id)
    setFocusRequest(n => n + 1)
  }
  function choose(name: string) {
    scrollToTop()
    update({ direction: name === direction ? '' : name, expanded: true })
  }
  function toggleRisk() {
    setState(prev => ({ ...prev, riskOpen: !prev.riskOpen }))
  }
  function preview(next: Preview) {
    setTarget(direction ? { ...next, direction } : next)
    if (!next.list) update({ selected: next.versionId, selectedDirection: next.direction ?? '' })
  }

  return <section ref={workspace} className={styles.workspace} aria-label={t('版本工作台')}>
    <h1 className="sr-only" tabIndex={-1}>{t('版本工作台')}</h1>
    <DashboardToolbar view={view} direction={direction} status={status} directions={names} counts={model.counts}
      versionsCount={data.versions.length}
      onView={changeView} onDirection={choose} onStatus={status => {
        scrollToTop()
        update({ status, expanded: true })
      }}
      onResetFilters={() => {
        scrollToTop()
        update({ direction: '', status: 'all', expanded: true })
      }}
      onCreate={onCreate} onCreateDirection={canManage ? onCreateDirection : undefined} />
    {showRiskArea && <DashboardRisks key={direction + ':' + status} risks={model.risks} today={today} open={showRisks}
      single={riskCount === 1} reset={() => choose('')} toggle={toggleRisk} locate={locate} preview={preview} />}
    {!data.versions.length ? (
      onboardingMode === 'demo' ? (
        <DashboardDemoView onCreateRequirement={onCreateRequirement} />
      ) : onboardingMode === 'onboarding' ? (
        <DashboardOnboarding
          projectCount={data.projects.length}
          requirementCount={data.requirements.length}
          onPickProject={onPickProject ?? onProjects}
          onCreateRequirement={onCreateRequirement}
          onTeamSection={onTeamSection}
          onOpenCollab={() => useWorkspace.getState().openCollab()}
        />
      ) : (
        <DashboardEmptyState
          onCreate={onCreate}
          onProjects={onProjects}
          projectCount={data.projects.length}
          onPickProject={onPickProject}
          onCreateRequirement={onCreateRequirement}
          onRestoreOnboarding={restoreOnboarding}
        />
      )
    ) : !rows.length ? <div className={emptyStyles.filteredEmpty} role="status">
      <h2>{t('当前筛选下没有版本')}</h2>
      <div className={emptyStyles.filteredActions}>
        <Button size="xs" variant="outline" onClick={() => update({ direction: '', status: 'all' })}>{t('清除筛选')}</Button>
        {direction && onDirection && <Button size="xs" variant="ghost" onClick={() => onDirection(direction)}>{t('进入业务看板')}</Button>}
      </div>
    </div> : <>
      <div ref={board} className={styles.board}>
        <TabStage tabKey={view}>
          {view === 'schedule' && <DashboardSchedule rows={rows} today={today} month={month} selected={state.selected}
            expanded={showRisks} toggle={showRiskArea ? toggleRisk : undefined}
            focusRequest={focusRequest} changeMonth={month => update({ month })}
            onSelect={id => update({ selected: id, selectedDirection: '' })} preview={preview} />}
          {view === 'list' && <div className={stream.layout}>
            <DashboardVersions rows={rows} today={today} selected={selected} byDate={byDate} expanded={expanded}
              ongoing={state.ongoing} onOngoing={() => update({ ongoing: !state.ongoing })}
              archived={state.archived} showAll={status === 'all'} onArchive={() => update({ archived: !state.archived })}
              onSort={() => update({ byDate: !byDate })} onVersion={onVersion} preview={preview}
              onToggle={id => update({ selected: id, selectedDirection: '', expanded: selected !== id || !expanded })} />
            <DashboardContextRail groups={groups} projects={data.projects} rows={rows} choose={choose}
              onProject={onProject} onProjects={onProjects} onPickProject={onPickProject} onTeamSection={onTeamSection} />
          </div>}
          {view === 'business' && <DashboardGroupedStream names={names} groups={groups} rows={rows}
            showList={() => changeView('list')} selected={state.selected} selectedDirection={state.selectedDirection}
            preview={preview} choose={choose} onDirection={onDirection} />}
        </TabStage>
      </div>
    </>}
    {target && <DashboardPreview target={target} row={row} change={setTarget} locate={locate} onVersion={onVersion} onRequirement={onRequirement} />}
  </section>
}
