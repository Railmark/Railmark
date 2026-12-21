'use client'

import { t } from '../../../lib/i18n'
import { ArrowLeft, ArrowRight, Inbox } from 'lucide-react'
import { Activity, useImperativeHandle, useMemo, useState, type Ref } from 'react'
import { useTeamStore } from '../../../lib/cloud/team-store'
import { priorityRank } from '../../../lib/constants'
import type { Requirement, Workspace } from '../../../lib/mygo'
import { useGitChecks } from '../../../lib/git-checks'
import { buildSubIssueMap, deliveryIssues, topLevelRequirements } from '../../../lib/workspace-data'
import { useWorkspace } from '../../../lib/workspace-store'
import { Button } from '../../ui/button'
import ui from '../dashboard/dashboard.module.scss'
import { groupRequirements } from '../requirement/requirement-list'
import { directions, filterRequirements } from '../version/requirement-filters'
import { poolFilters, useVersionLists, type VersionFilters } from '../version/version-list-state'
import { PoolBoard } from './pool-board'
import { PoolCalendar } from './pool-calendar'
import { PoolCompose } from './pool-compose'
import { PoolPlanner } from './pool-planner'
import { EmptyPanel } from '../shared/empty-panel'
import { ListDetailSplit, ListPaneToggle, useListPane } from '../shared/list-detail-split'
import { PoolQueue } from './pool-queue'
import { PoolResult, type Result } from './pool-result'
import { PoolReader } from './pool-reader'
import { PoolToolbar, type View } from './pool-toolbar'
import styles from './pool.module.scss'

export interface PoolActions { create: () => void }

interface Props {
  data: Workspace
  ref?: Ref<PoolActions>
  onOpen: (item: Requirement) => void
  onBrowserSettings?: () => void
}

function useRows(data: Workspace, filters: VersionFilters, byDate: boolean) {
  const actors = useTeamStore(s => s.actors)
  const squads = useTeamStore(s => s.squads)
  const checks = useGitChecks(s => s.checks)
  return useMemo(() => {
    const versions = new Map(data.versions.map(v => [v.id, v]))
    const roots = topLevelRequirements(data.requirements)
    const children = buildSubIssueMap(data.requirements)
    const summary = directions(roots)
    const issues = new Set(data.requirements.filter(r => r.projects.some(p =>
      deliveryIssues(p, checks[p.directoryId]?.status).length)).map(r => r.parentId || r.id))
    const attention = issues.size ? issues : new Set(data.requirements.filter(r => r.projects.some(p =>
      !p.branch || (p.state !== 'done' && p.state !== 'merged'))).map(r => r.parentId || r.id))
    const { filtered, calendar } = filterRequirements(roots, children, filters, attention, data.versions, data, actors, true)
    filtered.sort((a, b) => (byDate ? (a.plannedDate || 'z').localeCompare(b.plannedDate || 'z') : 0)
      || priorityRank(a.priority) - priorityRank(b.priority) || a.id - b.id)
    const groups = groupRequirements(filtered, filters.groupBy, squads)
    const ordered = groups.flatMap(g => g.items)
    const order = new Map(ordered.map((r, i) => [r.id, i]))
    calendar.sort((a, b) => (order.get(a.parentId || a.id) ?? 0) - (order.get(b.parentId || b.id) ?? 0))
    return { versions, children, summary, hasIssues: !!issues.size, attention: attention.size, calendar, groups, rows: ordered }
  }, [data, filters, byDate, actors, squads, checks])
}

export function RequirementPool({ data, ref, onOpen, onBrowserSettings }: Props) {
  const filters = useVersionLists(s => s.filters[0] ?? poolFilters)
  const setFilters = useVersionLists(s => s.setFilters)
  const highlight = useWorkspace(s => s.newRequirementId)
  const [id, select] = useState(highlight)
  const [byDate, sort] = useState(false)
  const [source, setSource] = useState<View>()
  const [adjusting, setAdjusting] = useState(false)
  const [batchFrom, setBatchFrom] = useState<View>()
  const [checked, setChecked] = useState(new Set<number>())
  const [draft, setDraft] = useState<{ preset: VersionFilters, from: View, saved?: number, key: number }>()
  const [composing, compose] = useState(false)
  const [detail, showDetail] = useState(false)
  const [message, setMessage] = useState<Result>()
  const { groups, rows, children, versions, summary, calendar, attention, hasIssues } = useRows(data, filters, byDate)
  const current = rows.find(r => r.id === id) ?? rows[0]
  const view: View = filters.viewMode === 'board' || filters.viewMode === 'calendar' ? filters.viewMode : 'list'
  const batch = adjusting && !!batchFrom && view === 'list' && !composing
  const pending = checked.size > 0
  const listPane = useListPane('pool', !!current || composing || (batch && pending))
  const readOnly = versions.get(filters.targetVersionId)?.state === 'released'
  const eligible = rows.some(r => versions.get(r.versionId)?.state !== 'released')
  const visibleIds = new Set(rows.map(r => r.id))
  const hidden = data.requirements.filter(r => checked.has(r.id) && !visibleIds.has(r.parentId || r.id)).length

  function filter(patch: Partial<VersionFilters>) {
    const released = patch.targetVersionId && versions.get(patch.targetVersionId)?.state === 'released'
    setFilters(0, { ...filters, ...(released && filters.state === 'open' ? { state: 'all' } : {}), ...patch })
  }
  function switchTo(next: View) {
    if (!checked.size) setBatchFrom(undefined)
    setAdjusting(false)
    compose(false)
    setSource(undefined)
    showDetail(false)
    filter({ viewMode: next })
  }
  function review(item: Requirement) {
    if (item.parentId) { onOpen(item); return }
    compose(false)
    setAdjusting(false)
    if (view !== 'list') {
      setSource(view)
      filter({ viewMode: 'list' })
    }
    showDetail(true)
    select(item.id)
  }
  function start(state = filters.state) {
    if (composing) { document.getElementById('request-title')?.focus(); return }
    if (message?.created) setMessage(undefined)
    if (!draft || draft.saved) setDraft({ preset: { ...filters, state }, from: view, key: (draft?.key ?? 0) + 1 })
    setAdjusting(false)
    compose(true)
    filter({ viewMode: 'list' })
    showDetail(true)
  }
  useImperativeHandle(ref, () => ({ create: () => start() }))
  function closeDraft(discard = false) {
    switchTo(draft?.from ?? 'list')
    if (discard) setDraft(undefined)
  }
  function created(id: number, refreshed: boolean) {
    setDraft(draft && refreshed ? { ...draft, saved: id } : undefined)
    compose(false)
    setSource(undefined)
    const item = useWorkspace.getState().data?.requirements.find(r => r.id === id)
    select(id)
    showDetail(true)
    setMessage({ text: refreshed && item ? t('已创建 {0}', item.key) : t('已创建，重新读取后可查看。'), created: refreshed ? id : undefined,
      revision: useWorkspace.getState().data?.planning?.revision })
  }
  function endBatch(saved?: Result) {
    setChecked(new Set())
    setBatchFrom(undefined)
    switchTo(batchFrom || 'list')
    if (saved) setMessage(saved)
  }
  function singleSaved(result: Result) {
    if (!current.versionId) {
      const next = rows.slice(rows.indexOf(current) + 1).find(r => !r.versionId)
        || rows.find(r => !r.versionId && r.id !== current.id)
      select(next?.id ?? current.id)
    }
    setMessage(result)
  }
  function clear() { setFilters(0, { ...poolFilters, state: 'all', viewMode: view }) }
  const reset = !current && (data.requirements.length > 0 || readOnly)
  const queue = view === 'list'
  const active = !composing && !batch ? current?.id : 0

  return <section className={`${ui.workspace} ${styles.pool} rm-enter`} aria-label={t('需求池')}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
        !event.currentTarget.contains(event.target as Node) || document.querySelector('[role=dialog],[role=listbox],[role=menu]')) return
      if (composing) closeDraft()
      else if (batch && detail) showDetail(false)
      else if (source) switchTo(source)
      else showDetail(false)
    }}>
    <PoolToolbar data={data} filters={filters} onFilter={filter} onView={switchTo} summary={summary} attention={attention} hasIssues={hasIssues}
      listToggle={queue && (current || composing || (batch && pending)) ? <ListPaneToggle pane={listPane} /> : undefined}
      reading={queue && (composing || (detail && !!current && !batch))} batch={batch} composing={composing} draft={!!draft && !draft.saved} selected={checked.size} canBatch={eligible} readOnly={readOnly}
      onCreate={() => composing ? closeDraft() : start()} onBatch={() => {
        if (batch) return endBatch()
        setBatchFrom(batchFrom || view)
        setAdjusting(true)
        filter({ viewMode: 'list' })
        showDetail(false)
      }} />
    {message && <PoolResult key={message.revision + ':' + message.text} data={data} result={message}
      outside={!!message.created && !rows.some(r => r.id === message.created)}
      onClear={clear} onClose={() => setMessage(undefined)} onUndo={id => {
        if (message.created) {
          if (draft) setDraft({ ...draft, saved: undefined })
          compose(true)
          filter({ viewMode: 'list' })
          showDetail(true)
          setMessage(undefined)
        } else {
          select(id)
          setMessage({ text: t('已撤销调整') })
        }
      }} />}
    {batch && hidden > 0 && <div className={styles.notice}>{t('有')} {hidden} {t('条已选需求不在筛选范围内，仍会参与调整。')}
      <Button variant="ghost" size="xs" onClick={() => setChecked(new Set())}>{t('清空选择')}</Button></div>}
    {queue && !current && !composing && !batch && <div className="pt-3.5">
      <EmptyPanel icon={<Inbox />} title={reset ? t('没有符合条件的需求') : t('需求池还是空的')}
        body={reset ? t('请调整筛选条件') : t('只需标题就能记录需求，版本和负责人可以稍后安排。')}
        action={reset ? <Button size="sm" variant="outline" onClick={clear}>{t('清除筛选')}</Button>
          : !draft && <Button size="sm" onClick={() => start()}>{t('创建第一条需求')}</Button>} />
    </div>}
    <div className={styles.layout} hidden={!queue || (!current && !composing && !batch)}>
      <ListDetailSplit pane={listPane} mobileDetail={detail && (!!current || composing || batch)}
        list={(current || batch || composing) && <PoolQueue selected={active || 0} groups={groups} versions={versions}
          childrenById={children} empty={!data.requirements.length}
          onClear={clear} onRead={review} onOpen={onOpen} byDate={byDate} onSort={sort} onSelectAll={ids => setChecked(new Set(ids))}
          selection={batch ? { ids: checked, toggle: (id, value) => {
            const next = new Set(checked)
            if (value) next.add(id)
            else next.delete(id)
            setChecked(next)
          } } : undefined} />}>
        {draft && (!draft.saved || message?.created === draft.saved) && <PoolCompose key={draft.key} data={data} preset={draft.preset}
          visible={composing} onStash={() => closeDraft()} onCancel={() => closeDraft(true)}
          onCreated={created} onBrowserSettings={onBrowserSettings} />}
        {batchFrom && <div className={styles.batch} hidden={!batch}>
          <PoolPlanner data={data} ids={[...checked]} onCancel={() => endBatch()} onSaved={endBatch} />
        </div>}
        {queue && !composing && !batch && current && <PoolReader data={data} key={current.id + ':' + current.versionId} item={current} rows={rows}
          childrenItems={children.get(current.id) ?? []} source={source} onBack={() => switchTo(source || 'list')}
          onRead={review} onOpen={onOpen} onSaved={singleSaved} />}
      </ListDetailSplit>
      {!composing && (batch || current) && <div className={styles.mobile}>
        <Button variant="secondary" size="xs" disabled={!detail && batch && !pending}
          onClick={() => showDetail(!detail)}>
          {detail ? <><ArrowLeft aria-hidden />{t('返回队列')}</> :
            <>{batch ? t('预览调整 · {0}', checked.size) : t('审阅需求')}<ArrowRight aria-hidden /></>}
        </Button>
      </div>}
    </div>
    {(view === 'board' || source === 'board') && <Activity mode={view === 'board' ? 'visible' : 'hidden'}>
      <PoolBoard rows={rows} versions={versions} selected={current?.id} byDate={byDate} onSort={sort}
      state={filters.state} onState={state => filter({ state })} onRead={review} onCreate={readOnly || (draft && !draft.saved) ? undefined : start} />
    </Activity>}
    {(view === 'calendar' || source === 'calendar') && <Activity mode={view === 'calendar' ? 'visible' : 'hidden'}>
      <PoolCalendar rows={calendar} versions={versions} target={filters.targetVersionId}
      selected={id || current?.id} onSelect={r => select(r.id)} onRead={review} />
    </Activity>}
  </section>
}
