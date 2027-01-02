'use client'

import { ArrowLeft, ArrowRight, Inbox, SearchX } from 'lucide-react'
import { useCallback, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useRows, type PoolOrder } from './use-pool-rows'
import { t } from '@/lib/i18n'
import type { ReaderNavigation } from './use-reader-edit'
import type { Requirement, Workspace } from '@/lib/mygo'
import { usePageArchetype } from '@/lib/page-archetype'
import { useWorkspace } from '@/lib/workspace-store'
import { Button } from '@/components/ui/button'
import ui from '../dashboard/dashboard.module.scss'
import { RequirementDetail, type RequirementNavigation } from '../requirement/requirement-detail'
import { EmptyPanel } from '../shared/empty-panel'
import { ListDetailSplit, SeamlessPaneToggle, useListPane } from '../shared/list-detail-split'
import { poolFilters, useVersionLists, type VersionFilters } from '../version/version-list-state'
import { PoolAlternateScenes } from './pool-alternate-scenes'
import { PoolBatchTable } from './pool-batch-table'
import { PoolCompose } from './pool-compose'
import { hasPoolDraft, readPoolDrafts } from './pool-compose-draft'
import { PoolCounts } from './pool-type-filter'
import { PoolPlanner } from './pool-planner'
import { PoolIslandList } from './pool-island-list'
import { PoolQueue } from './pool-queue'
import r3Styles from './pool-r3.module.scss'
import { PoolReader } from './pool-reader'
import { PoolResult, type Result } from './pool-result'
import { PoolQueueHeader, PoolToolbar, type View } from './pool-toolbar'
import styles from './pool.module.scss'

export interface PoolActions { create: () => void; leave: (run: () => void) => void; resetToList?: () => void }
interface Props { data: Workspace; ref?: Ref<PoolActions>; onOpen: (item: Requirement) => void; onBrowserSettings?: () => void }

export function RequirementPool({ data, ref, onOpen, onBrowserSettings }: Props) {
  const storageKey = useTeamStore(s => 'railmark:backlog:v1:' + JSON.stringify([scopeKey(s), s.user?.id]))
  return <ScopedPool key={storageKey} storageKey={storageKey} {...{data, ref, onOpen, onBrowserSettings}} />
}

function ScopedPool({ storageKey, data, ref, onOpen, onBrowserSettings }: Props & { storageKey: string }) {
  const archetype = usePageArchetype('pool')
  const filters = useVersionLists(s => s.filters[0] ?? poolFilters)
  const setFilters = useVersionLists(s => s.setFilters)
  const highlight = useWorkspace(s => s.newRequirementId)
  const [editing, setEditing] = useState(false)
  const [id, select] = useState(highlight)
  const [order, sort] = useState<PoolOrder>('priority')
  const [source, setSource] = useState<View>()
  const [adjusting, setAdjusting] = useState(false)
  const [batchFrom, setBatchFrom] = useState<View>()
  const [checked, setChecked] = useState(new Set<number>())
  const [draft, setDraft] = useState<{ preset: VersionFilters; plannedDate?: string; fresh?: boolean; from: View; saved?: number; key: number } | undefined>(() =>
    hasPoolDraft(storageKey) ? { preset: filters, from: 'list', key: 1 } : undefined)
  const [hasEdits, setHasEdits] = useState(!!draft)
  const noteDraft = useCallback((dirty: boolean) => {
    setHasEdits(dirty)
    setDraft(prev => prev?.fresh ? { ...prev, fresh: false } : prev)
  }, [])
  const calendarDate = useRef<string | undefined>(undefined)
  const [requestedDate, setRequestedDate] = useState<string>()
  const [requestedLane, setRequestedLane] = useState<string>()
  const [composing, compose] = useState(false)
  const [detail, showDetail] = useState(highlight > 0)
  const [message, setMessage] = useState<Result>()
  const clearMessage = useCallback(() => setMessage(undefined), [])
  const { groups, rows, children, versions, versionNames, checks, summary, calendar, counts, attention, hasIssues } = useRows(data, filters, order)
  const current = rows.find(r => r.id === id) ?? rows[0]
  const view: View = filters.viewMode === 'board' || filters.viewMode === 'calendar' ? filters.viewMode : 'list'
  const queue = view === 'list'
  const batch = adjusting && !!batchFrom && queue && !composing
  const pending = checked.size > 0
  const listPane = useListPane('pool', !!current || composing || (batch && pending))
  const readOnly = versions.get(filters.targetVersionId)?.state === 'released'
  const eligible = rows.some(r => versions.get(r.versionId)?.state !== 'released')
  const visibleIds = new Set(rows.map(r => r.id))
  const hidden = data.requirements.filter(r => checked.has(r.id) && !visibleIds.has(r.parentId || r.id)).length
  const island = archetype === 'island'

  const editor = useRef<ReaderNavigation>(null)
  const detailNav = useRef<RequirementNavigation>(null)
  function leave(run: () => void) {
    if (detailNav.current) detailNav.current.leave(run)
    else if (editor.current) editor.current.leave(run)
    else run()
  }
  function filter(patch: Partial<VersionFilters>) {
    const released = patch.targetVersionId && versions.get(patch.targetVersionId)?.state === 'released'
    setFilters(0, { ...filters, ...(released && filters.state === 'open' ? { state: 'all' } : {}), ...patch })
  }
  function switchTo(next: View) {
    if (!checked.size) setBatchFrom(undefined)
    setAdjusting(false); compose(false); setSource(undefined); showDetail(false); filter({ viewMode: next })
  }
  function openDetail(item: Requirement) {
    leave(() => {
      if (!item.parentId && queue) select(item.id)
      onOpen(item)
    })
  }
  function changeOrder(value: PoolOrder) {
    if (current) select(current.id)
    sort(value)
  }
  function changeFilter(patch: Partial<VersionFilters>) {
    leave(() => {
      if (current && queue && !batch && !composing && filters.query && patch.query !== undefined) select(current.id)
      filter(patch)
    })
  }
  function read(item: Requirement) { leave(() => review(item)) }
  function review(item: Requirement) {
    if (item.parentId) { onOpen(item); return }
    compose(false); setAdjusting(false)
    if (view !== 'list') { setSource(view); filter({ viewMode: 'list' }) }
    showDetail(true); select(item.id)
  }
  const canResume = !!draft && (draft.saved ? hasPoolDraft(storageKey) : hasEdits)
  function start(lane?: string, plannedDate?: string, fresh = false) {
    if (readOnly && (!canResume || fresh)) return
    if (composing) { document.getElementById('request-title')?.focus(); return }
    if (message?.created) setMessage(undefined)
    const resume = canResume && !fresh
    setRequestedDate(resume ? plannedDate : undefined)
    setRequestedLane(resume ? lane : undefined)
    if (!resume || !draft || draft.saved) setDraft({ plannedDate, fresh: fresh && canResume, preset: { ...filters, state: lane ?? filters.state }, from: view, key: (draft?.key ?? 0) + 1 })
    else if (lane || plannedDate) setDraft({ ...draft, preset: filters, from: view })
    setAdjusting(false); compose(true); filter({ viewMode: 'list' }); showDetail(true)
  }
  function newIssue() {
    const date = view === 'calendar' ? calendarDate.current : undefined
    start(undefined, date, !date)
  }
  useImperativeHandle(ref, () => ({
    create: () => leave(newIssue),
    leave,
    resetToList: () => leave(() => { compose(false); setAdjusting(false); setSource(undefined); showDetail(false) }),
  }))
  function closeDraft(discard = false) {
    switchTo(draft?.from ?? 'list')
    if (discard) {
      const kept = hasPoolDraft(storageKey)
      setHasEdits(kept)
      setDraft(kept ? { preset: filters, from: draft?.from ?? 'list', key: (draft?.key ?? 0) + 1 } : undefined)
    }
  }
  function created(newId: number, refreshed: boolean) {
    setDraft(draft && (refreshed || hasPoolDraft(storageKey)) ? { ...draft, saved: newId } : undefined)
    compose(false); setSource(draft?.from === 'list' ? undefined : draft?.from)
    const item = useWorkspace.getState().data?.requirements.find(r => r.id === newId)
    select(newId); showDetail(true)
    setMessage({ text: refreshed && item ? t('已创建 {0}', item.key) : t('已创建，重新读取后可查看。'),
      created: refreshed ? newId : undefined, revision: useWorkspace.getState().data?.planning?.revision })
  }
  function endBatch(saved?: Result) {
    setChecked(new Set()); setBatchFrom(undefined); switchTo(batchFrom || 'list')
    if (saved?.focusId) select(saved.focusId)
    if (saved) setMessage(saved)
  }
  function singleSaved(result: Result) {
    if (!current.versionId) {
      const next = rows.slice(rows.indexOf(current) + 1).find(r => !r.versionId) || rows.find(r => !r.versionId && r.id !== current.id)
      select(next?.id ?? current.id)
    }
    setMessage(result)
  }
  const clear = () => setFilters(0, { ...poolFilters, state: 'all', viewMode: view })
  const keepQueue = !!current || data.requirements.length > 0 || !!filters.query || readOnly
  const noMatch = queue && !current && !batch && !composing && data.requirements.length > 0 && (
    <div className={styles.readerEmpty}>
      <SearchX aria-hidden size={30} />
      <strong>{t('暂无匹配结果')}</strong>
      <Button size="xs" variant="ghost" className="text-accent-soft-foreground" onClick={clear}>{t('查看全部需求')}</Button>
    </div>
  )
  const active = !composing && !batch ? current?.id : 0
  const reading = queue && (composing || (detail && !!current && !batch))
  const fullDetail = island && queue && detail && !batch && !composing && !!current
  const toggleBtn = listPane.collapsed ? <SeamlessPaneToggle pane={listPane} /> : undefined
  const noticeBanner = message && <PoolResult key={message.revision + ':' + message.text} data={data} result={message}
    outside={!!(message.created || message.focusId) && !rows.some(r => r.id === (message.created || message.focusId))} onClear={() => leave(clear)} onClose={clearMessage}
    onUndo={undoId => {
      if (message.created) { if (draft) setDraft({ ...draft, saved: undefined }); compose(true); filter({ viewMode: 'list' }); showDetail(true); setMessage(undefined) }
      else { select(undoId); setMessage({ text: t('已撤销调整'), transient: true }) }
    }} />
  const batchPlannerNode = batchFrom && <PoolPlanner data={data} ids={[...checked]} visibleIds={visibleIds} onSelectionChange={setChecked} paneToggle={!island ? toggleBtn : undefined}
    onCancel={() => endBatch()} onSaved={endBatch} />
  const composeNode = draft && (!draft.saved || message?.created === draft.saved) && <PoolCompose storageKey={storageKey} key={draft.key} data={data} preset={draft.preset} plannedDate={draft.plannedDate}
    visible={composing} fresh={draft.fresh} requestedDate={requestedDate} requestedLane={requestedLane} onEdits={noteDraft}
    paneToggle={island ? undefined : toggleBtn} onStash={() => closeDraft()} onCancel={() => closeDraft(true)}
    onCreated={created} onBrowserSettings={onBrowserSettings} />

  return <PoolCounts value={counts}><section className={fullDetail ? styles.pool : `${ui.workspace} ${styles.pool}`} aria-label={t('需求池')}
    onKeyDown={event => {
      if (fullDetail) return
      if (editor.current && !event.defaultPrevented && !event.nativeEvent.isComposing) {
        editor.current.keys(event)
        return
      }
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
        (!composing && (editing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) ||
        !event.currentTarget.contains(event.target as Node) || document.querySelector('[role=dialog],[role=listbox],[role=menu]')) return
      if (composing) closeDraft()
      else if (batch && detail) showDetail(false)
      else if (source) switchTo(source)
      else showDetail(false)
    }}>
    <div className={styles.unifiedShell}>
      <div className={styles.unifiedFrame}>
        {!fullDetail && <PoolToolbar data={data} filters={filters} onFilter={changeFilter} onView={view => leave(() => switchTo(view))} summary={summary} attention={attention} hasIssues={hasIssues}
          reading={reading} batch={batch} composing={composing} draft={canResume && !composing ? Math.max(1, readPoolDrafts(storageKey).length) : 0} selected={checked.size} canBatch={eligible} readOnly={readOnly}
          showFilterBar={!queue || (island && batch)}
          onCreate={() => leave(newIssue)} onResume={() => leave(() => start())}
          onBatch={() => leave(() => { if (batch) return endBatch(); setBatchFrom(batchFrom || view); setAdjusting(true); filter({ viewMode: 'list' }); showDetail(false) })} />}
        {noticeBanner && <div inert={editing} className={styles.frameBanner}>{noticeBanner}</div>}
        {queue && batch && (!island || pending) && <div className={styles.frameNotice} role="status">
          <span>{hidden ? t('已选 {0} 条，含筛选外 {1} 条', checked.size, hidden) : t('已选择 {0} 条', checked.size)}</span>
          <Button variant="ghost" size="xs" disabled={!pending} onClick={() => setChecked(new Set())}>{t('清空全部')}</Button></div>}
        {queue && !keepQueue && !composing && !batch && <div className={styles.frameEmpty}>
          <EmptyPanel className="border-none bg-transparent" icon={<Inbox />} title={t('需求池还是空的')}
            body={t('填写标题、业务线和需求描述，版本和负责人可以稍后安排。')}
            action={(!draft || !hasEdits || !!draft.saved) && <Button size="sm" onClick={() => start()}>{t('创建第一条需求')}</Button>} />
        </div>}

        {island && batch && <div className={r3Styles.r3BatchShell}>
          <PoolBatchTable data={data} rows={rows} versions={versions} checked={checked}
            onCheckedChange={setChecked} inspector={batchPlannerNode} />
        </div>}
        {island && <div className={r3Styles.r3Container} hidden={!queue || batch || (!keepQueue && !composing)}>
          {!composing && !detail ? (
            <PoolIslandList data={data} groups={groups} selected={id > 0 ? (active || 0) : 0}
              summary={summary} attention={attention} hasIssues={hasIssues} order={order} onSort={changeOrder} hasRows={!!rows.length}
              filters={filters} onFilter={changeFilter} onRead={read} onClear={() => leave(clear)}
              onScheduled={text => setMessage({ text, transient: true })} empty={!data.requirements.length} />
          ) : composing ? (
            <div className={r3Styles.r3Shell} data-reading={reading}>
              {composeNode && <div className={r3Styles.r3Tray}>
                <div className={r3Styles.r3Card}>{composeNode}</div>
              </div>}
            </div>
          ) : fullDetail && current ? (
            <div className="min-h-0 min-w-0 flex-1">
              <RequirementDetail ref={detailNav} fromPool key={current.id + ':' + current.versionId}
                requirement={current} projects={data.projects} requirements={data.requirements} versions={data.versions}
                poolRows={rows} onPoolSaved={singleSaved}
                backLabel={source === 'board' ? t('返回看板') : source === 'calendar' ? t('返回日历') : t('返回需求池')}
                onBack={() => leave(() => {
                  if (source) switchTo(source)
                  else { showDetail(false); requestAnimationFrame(() => document.getElementById('requirement-link-' + current.id)?.focus({ preventScroll: true })) }
                })}
                onChanged={() => void useWorkspace.getState().reload()}
                onOpenQueue={read} onOpenRequirement={item => item.parentId ? openDetail(item) : read(item)}
                onProject={projectId => useWorkspace.getState().openProject(projectId)}
                onGit={req => useWorkspace.getState().setGit(req)} />
            </div>
          ) : null}
        </div>}

        {!island && <div className={styles.splitStage} hidden={!queue || (!keepQueue && !composing && !batch)}>
          <ListDetailSplit pane={listPane} seamless mobileDetail={detail && (!!current || composing || batch)}
            list={(keepQueue || batch || composing) && <div className={styles.queueColumn}>
              <PoolQueueHeader data={data} filters={filters} onFilter={changeFilter} summary={summary} attention={attention} hasIssues={hasIssues}
                reading={reading} order={order} onSort={changeOrder} showSort={!!rows.length}
                listToggle={(current || composing || (batch && pending)) ? <SeamlessPaneToggle pane={listPane} /> : undefined} />
              <div className={styles.queueBody}>
                <PoolQueue filters={filters} onFilter={changeFilter} selected={active || 0} groups={groups} versions={versions} childrenById={children} empty={!data.requirements.length}
                  onClear={() => leave(clear)} onRead={read} onOpen={openDetail}
                  onSelectAll={ids => setChecked(new Set(ids))}
                  selection={batch ? { ids: checked, resultCount: checked.size - hidden, toggle: (itemId, value) => {
                    const next = new Set(checked); if (value) next.add(itemId); else next.delete(itemId); setChecked(next)
                  } } : undefined} />
              </div>
            </div>}>
            {noMatch}
            {composeNode}
            {batchFrom && <div className={styles.batch} hidden={!batch}>{batchPlannerNode}</div>}
            {queue && !composing && !batch && current && <PoolReader data={data} key={current.id + ':' + current.versionId} item={current} rows={rows}
              childrenItems={children.get(current.id) ?? []} source={source} paneToggle={toggleBtn}
              navigation={editor} onEditing={setEditing} onBack={() => leave(() => switchTo(source || 'list'))} onRead={read} onOpen={openDetail} onSaved={singleSaved} />}
          </ListDetailSplit>
        </div>}

        <PoolAlternateScenes data={data} view={view} source={source} draftFrom={draft?.from} filters={filters}
          rows={rows} childrenByParent={children} checks={checks} versions={versions} versionNames={versionNames}
          calendar={calendar} readOnly={readOnly} onActiveDay={day => { calendarDate.current = day }}
          onFilter={filter} onStart={start} onReview={review} />
      </div>
      {!island && queue && !composing && (batch || current) && <div className={styles.mobile}>
        <Button variant="secondary" size="xs" disabled={!detail && batch && !pending} onClick={() => leave(() => showDetail(!detail))}>
          {detail ? <><ArrowLeft aria-hidden />{t('返回队列')}</> :
            <>{batch ? t('预览调整 · {0}', checked.size) : t('审阅需求')}<ArrowRight aria-hidden /></>}
        </Button>
      </div>}
    </div>
  </section></PoolCounts>
}
