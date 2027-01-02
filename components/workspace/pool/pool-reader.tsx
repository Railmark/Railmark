'use client'

import { ArrowLeft, ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronUp, Copy, Package, Pencil } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorLine } from '@/components/ui/form-parts'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useCommentOnly } from '@/lib/discussion/permission'
import { t } from '@/lib/i18n'
import { Desk, type Requirement, type Workspace } from '@/lib/mygo'
import { requirementType, requirementTypeLabel } from '@/lib/requirement-type'
import { readableError } from '@/lib/utils'
import { useWorkspace } from '@/lib/workspace-store'
import { directionOf, directionTitle } from '../dashboard/dashboard-data'
import { Person } from '../dashboard/dashboard-parts'
import { Discussion, Jump } from '../discussion/discussion'
import { SourceNavigation } from '../discussion/sources'
import { useDiscussion } from '../discussion/use-discussion'
import { useRequirementSession } from '../requirement/collab-launch'
import { RequirementContent, RequirementDocumentView } from '../requirement/requirement-content'
import { RequirementListDate } from '../requirement/requirement-list-date'
import { RequirementStage, useStageDisclosure } from '../requirement/requirement-stage'
import { ActorPicker } from '../shared/actor-picker'
import { RequirementStatusPicker } from '../shared/inline-status'
import { PriorityLabel, PriorityPicker } from '../shared/priority-picker'
import { StateLabel } from '../shared/status'
import { useAsyncAction } from '../shared/use-async-action'
import { PoolPlanner } from './pool-planner'
import { ReaderCollab, ReaderLinks } from './pool-reader-sections'
import type { Result } from './pool-result'
import type { View } from './pool-toolbar'
import { EditControls, EditFields, EditStatus, EditTitle } from './reader-edit'
import { useReaderEdit, type ReaderNavigation } from './use-reader-edit'
import styles from './pool.module.scss'
import reader from './pool-reader.module.scss'

export interface ReaderProps {
  navigation: RefObject<ReaderNavigation | null>, onEditing?: (editing: boolean) => void
  data: Workspace, rows: Requirement[], item: Requirement, childrenItems: Requirement[], source?: View, paneToggle?: ReactNode,
  onBack: () => void, onRead: (item: Requirement) => void, onOpen: (item: Requirement) => void,
  onSaved: (result: Result) => void
}

function VersionChip({ item, data, rows, onRead, onSaved, primary }: Pick<ReaderProps, 'item' | 'data' | 'rows' | 'onRead' | 'onSaved'> & { primary?: boolean }) {
  const [open, setOpen] = useState(false)
  const version = data.versions.find(v => v.id === item.versionId)
  const skip = rows.slice(rows.indexOf(item) + 1).find(r => !r.versionId) ?? rows.find(r => !r.versionId && r.id !== item.id)
  const label = version?.name ?? t('未入版')
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger>
      {primary ? <Button type="button" size="xs"><Package aria-hidden />{t('安排版本')}</Button> :
      <Button type="button" size="xs" variant="ghost" aria-label={t('安排版本') + ' · ' + label}
        className={`${styles.propAction} ${reader.version}`}>
        <Package aria-hidden /><span className="truncate">{label}</span><ChevronDown aria-hidden />
      </Button>}
    </PopoverTrigger>
    <PopoverContent className={reader.schedule} align="start">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2">
        <PopoverTitle className="max-w-full truncate">{item.key} · {item.title}</PopoverTitle>
        {version && <Button size="xs" variant="ghost" className="max-w-full" onClick={() => {
          setOpen(false)
          useWorkspace.getState().openVersion(version.id)
        }}><span className="truncate">{version.name}</span><ArrowUpRight aria-hidden /></Button>}
      </div>
      <div className={reader.plan}>
        <PoolPlanner data={data} ids={[item.id]} single={item.versionId}
          onCancel={() => { setOpen(false); if (skip) onRead(skip) }} canSkip={!!skip && !item.versionId}
          onSaved={result => { setOpen(false); onSaved(result) }} />
      </div>
    </PopoverContent>
  </Popover>
}

function Properties({ props, readOnly }: { props: ReaderProps, readOnly: boolean }) {
  const { item, data } = props
  const { error, run, busy } = useAsyncAction()
  const store = useWorkspace.getState()
  const version = data.versions.find(v => v.id === item.versionId)
  return <>
    <div className={`${styles.propsBar} ${reader.chips}`}>
      {readOnly ? <>
        <span className={styles.propChip}><StateLabel state={item.state} plain /></span>
        <span className={styles.propChip}><PriorityLabel priority={item.priority} /></span>
        <span className={styles.propChip}><Person name={item.assignee} /></span>
        <span className={styles.propChip}><CalendarDays aria-hidden size={14} />{item.plannedDate || t('未定日期')}</span>
        {version && <Button variant="ghost" size="xs" className={styles.propAction} onClick={() => store.openVersion(version.id)}>
          <Package aria-hidden /><span className="truncate">{version.name}</span><ArrowUpRight aria-hidden />
        </Button>}
      </> : <>
        <RequirementStatusPicker requirement={item} plain className={styles.propAction} />
        <PriorityPicker requirement={item} className={styles.propAction} />
        <span className={styles.propActorWrap}>
          <ActorPicker actorId={item.assigneeActorId} value={item.assignee ?? ''} squadId={item.squadId ?? 0} disabled={busy}
            onChange={(assignee, assigneeActorId) => void run(async () => {
              await store.saveRequirementEdit(item.id, { assignee, assigneeActorId, revision: item.revision })
            })} />
        </span>
        <RequirementListDate item={item} className={styles.propAction} />
        <VersionChip {...props} />
      </>}
      {item.labels.map(label => <span key={label} className="text-xs text-muted wrap-anywhere">#{label}</span>)}
    </div>
    <ErrorLine message={error} />
  </>
}

function InlineTitle({ item, readOnly }: { item: Requirement; readOnly: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.title)
  const [error, setError] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const canceled = useRef(false)
  useEffect(() => { setDraft(item.title); setEditing(false); setError('') }, [item.id, item.title])
  useLayoutEffect(() => {
    const el = ref.current
    if (!editing || !el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [editing, draft])
  async function commit() {
    if (canceled.current) { canceled.current = false; return }
    const next = draft.trim()
    setEditing(false)
    if (!next || next === item.title) { setDraft(item.title); return }
    setError('')
    try {
      await useWorkspace.getState().saveRequirementEdit(item.id, { title: next, revision: item.revision })
    } catch (err) {
      setDraft(item.title)
      setError(readableError(err))
    }
  }
  return (
    <>
      <h2 id="pool-requirement-title" tabIndex={-1} className={reader.title} aria-label={item.title}>
        {editing ? (
          <textarea
            ref={ref}
            rows={1}
            autoFocus
            aria-label={t('需求标题')}
            className={reader.titleInput}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            onBlur={() => void commit()}
            onKeyDown={event => {
              if (event.key === 'Escape') { canceled.current = true; setDraft(item.title); setEditing(false) }
              else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur() }
            }}
          />
        ) : readOnly ? item.title : (
          <button type="button" aria-label={t('编辑需求标题')} onClick={() => setEditing(true)}>{item.title}</button>
        )}
      </h2>
      <ErrorLine message={error} />
    </>
  )
}

export function PoolReader(props: ReaderProps & { island?: boolean; hideHeader?: boolean }) {
  const { data, rows, item, childrenItems, source, paneToggle, onBack, onRead, onOpen, island, hideHeader } = props
  const [copied, setCopied] = useState('')
  const thread = useDiscussion(item.id, true)
  const disclosure = useStageDisclosure()
  const parent = item.parentId ? data.requirements.find(r => r.id === item.parentId) : undefined
  const session = useRequirementSession(item.id)
  const commentOnly = useCommentOnly()
  const readOnly = commentOnly || (!!item.versionId && data.versions.find(v => v.id === item.versionId)?.state !== 'open')
  const locked = readOnly || item.state === 'canceled' || parent?.state === 'canceled'
  const edit = useReaderEdit(props, locked)
  const editing = !island && !!edit.target && !locked
  const writing = editing && edit.writing
  const direction = directionOf(item)
  const index = rows.indexOf(item)
  const next = rows[index + 1]
  async function copy() {
    try {
      try { await Desk.copyText(item.key) } catch { await navigator.clipboard.writeText(item.key) }
      setCopied(t('已复制'))
    } catch { setCopied(t('复制失败')) }
    setTimeout(() => setCopied(''), 1800)
  }

  return <section className={reader.panel} data-editing={editing}
    onKeyDownCapture={event => {
      if (writing && event.key === 'Escape' && !event.nativeEvent.isComposing &&
        event.target instanceof Element && event.target.closest('[contenteditable=true]')) {
        event.stopPropagation()
        edit.keys(event)
      }
    }}
    data-workspace-dirty={editing && edit.form.dirty} data-island={island} aria-label={island ? undefined : t('需求审阅')}>
    {!hideHeader && <header className={reader.header} ref={edit.header}>
      {paneToggle}
      {source && <Button size="xs" variant="ghost" onClick={onBack}><ArrowLeft aria-hidden />{source === 'board' ? t('返回看板') : t('返回日历')}</Button>}
      <Button size="xs" variant="ghost" tooltip={t('复制需求编号')} onClick={() => void copy()}>
        <span className="font-mono text-xs font-semibold">{item.key}</span>
        {copied === t('已复制') ? <Check aria-hidden /> : <Copy aria-hidden />}
      </Button>
      {copied && <span role="status" className="text-[11px] text-muted">{copied}</span>}
      {!island && <div className={reader.crumb}>
        <span aria-hidden>/</span>
        <button type="button" className="truncate hover:text-accent-soft-foreground" onClick={() => edit.leave(() => useWorkspace.getState().openDirection(direction))}>
          {directionTitle(direction)}
        </button>
        <span aria-hidden>/</span>
        <span className="shrink-0">{requirementTypeLabel(requirementType(item))}</span>
      </div>}
      {edit.saved && <span role="status">{t('已保存')}</span>}
      {editing ? <EditControls edit={edit} island={island} /> : <div className={reader.actions}>
        <Jump thread={thread} compact />
        {!locked && <Button size="xs" variant="ghost" className="text-accent-soft-foreground" data-edit-trigger="body" onClick={() => edit.start('request-background')}>
          <Pencil aria-hidden />{t('编辑')}
        </Button>}
        <Button size="xs" variant="ghost" aria-label={t('打开详情')} onClick={() => onOpen(item)}>
          <ArrowUpRight aria-hidden />{t('详情')}
        </Button>
        {disclosure.button}
        <span className={styles.divider} aria-hidden />
        <Button size="icon-xs" variant="ghost" tooltip={t('上一条')} aria-label={t('上一条')} disabled={index < 1} onClick={() => onRead(rows[index - 1])}><ChevronUp aria-hidden /></Button>
        <Button size="icon-xs" variant="ghost" tooltip={t('下一条')} aria-label={t('下一条')} disabled={!next} onClick={() => onRead(next)}><ChevronDown aria-hidden /></Button>
      </div>}
    </header>}
    {editing && <EditStatus edit={edit} />}
    <ScrollArea className="min-h-0 flex-1" viewportProps={{ ref: edit.viewport, size: 0, className: reader.viewport }}>
      <div className={reader.paper}>
        {island ? <InlineTitle item={item} readOnly={locked} /> : (
          <h2 id="pool-requirement-title" tabIndex={-1} className={reader.title} aria-label={item.title}>{writing ? <EditTitle edit={edit} /> : locked || editing ? item.title :
            <button type="button" aria-label={t('编辑需求属性')} data-edit-trigger="title" onClick={() => edit.start('request-title')}>{item.title}</button>}
          </h2>
        )}
        {!island && !writing && <div ref={edit.strip}><Properties props={props} readOnly={locked || editing} /></div>}
        {!island && !editing && <RequirementStage item={item} version={data.versions.find(v => v.id === item.versionId)}
          thread={thread} readOnly={locked} disclosure={disclosure} childrenItems={childrenItems}
          plan={!locked && !item.parentId && !item.versionId && <VersionChip {...props} primary />} />}
        {session && !editing && <ReaderCollab item={item} readOnly={locked} />}
        {readOnly && !island && !commentOnly && <p className="mb-4 text-xs text-muted">{t('所属版本已发布或不可用，需求只读。')}</p>}
        {island ? (
          <RequirementContent requirement={item} thread={thread} editable={!locked} onDirtyChange={props.onEditing} />
        ) : (
          <>
            {writing && <EditFields edit={edit} item={item} data={data} />}
            <div hidden={writing}>
              {[item.background, item.scope, item.implementation, item.acceptance].some(value => value.trim()) || item.bodyDocument ?
                <RequirementDocumentView item={item} thread={writing ? undefined : thread} /> : <p className="text-sm text-muted">{t('暂无需求说明')}</p>}
            </div>
          </>
        )}
        <ReaderLinks item={item} readOnly={locked || editing} childrenItems={childrenItems} onOpen={onOpen}
          projectEditor={editing && edit.project && <EditFields edit={edit} item={item} data={data} />}
          onEdit={() => { if (island) onOpen(item); else edit.start('request-projects') }} />
        <div className={reader.section}>
          <SourceNavigation value={onOpen}>
            <Discussion root={parent ?? item} thread={thread} pool frozen={locked} />
          </SourceNavigation>
        </div>
      </div>
    </ScrollArea>
  </section>
}
