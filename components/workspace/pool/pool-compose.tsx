import { Bug, CodeXml, FileText, GitBranch, Sparkles } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DocumentImport } from '@/components/automation/document-import'
import { useRequirementDraft } from '@/components/editors/use-requirement-draft'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { generation } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { REQUIREMENT_STATES } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Workspace } from '@/lib/mygo'
import { outside } from '@/lib/planning/workspace'
import { canSaveDocument, requirementDocument, templateBody } from '@/lib/requirement-document'
import { creationTypes, type RequirementType } from '@/lib/requirement-type'
import { isLocalGitAvailable, WorkspaceAdapter } from '@/lib/workspace-adapter'
import { useWorkspace } from '@/lib/workspace-store'
import { RequirementComposer } from '../requirement/requirement-composer'
import type { VersionFilters } from '../version/version-list-state'
import { resolveDate, type Method } from './planning'
import { DraftConflict, OtherDrafts } from './pool-compose-choices'
import { readPoolDrafts, savePoolDrafts, type PoolDraft } from './pool-compose-draft'
import { PoolComposeHeader } from './pool-compose-header'
import { useComposeIsland } from './pool-compose-island'
import dock from './pool-compose-island.module.scss'
import { PoolComposeRail } from './pool-compose-rail'
import styles from './pool-compose.module.scss'
import pool from './pool.module.scss'

const icons = { business: FileText, fix: Bug, technical: CodeXml, experience: Sparkles }
const typeOf = (category: string): RequirementType => creationTypes.find(option => option.value === category)?.value ?? 'business'
const clean = (value: string) => value.replace(/^[\s\u200b-\u200d\ufeff]+|[\s\u200b-\u200d\ufeff]+$/gu, '')

interface Props {
  plannedDate?: string; requestedLane?: string; requestedDate?: string; fresh?: boolean; onEdits?: (dirty: boolean) => void
  data: Workspace; preset: VersionFilters; visible: boolean; paneToggle?: ReactNode; onStash: () => void; onCancel: () => void
  onCreated: (id: number, refreshed: boolean) => void; onBrowserSettings?: () => void; storageKey?: string
}

type Slot = { active?: PoolDraft; others: PoolDraft[]; plannedDate?: string; state?: string }

export function PoolCompose(props: Props) {
  const [slot, setSlot] = useState<Slot & { generation: number }>(() => {
    const drafts = readPoolDrafts(props.storageKey)
    const active = props.fresh ? undefined : drafts.shift()
    return { active, others: drafts, generation: 0, plannedDate: props.plannedDate }
  })
  // An explicit switch within the editor supersedes the day or lane used to enter it.
  const [switched, setSwitched] = useState(false)
  useLayoutEffect(() => { if (!props.visible) setSwitched(false) }, [props.visible])
  return <ComposeForm key={slot.generation} {...props} {...slot}
    requestedDate={switched ? undefined : props.requestedDate} requestedLane={switched ? undefined : props.requestedLane}
    activate={next => { setSwitched(props.visible); setSlot({ ...next, generation: slot.generation + 1 }) }} />
}

function ComposeForm({ data, preset, plannedDate, visible, requestedLane, requestedDate, onEdits, paneToggle, onStash, onCancel,
  onCreated, onBrowserSettings, storageKey, active: stored, others, state, activate }: Props & Slot & { activate: (slot: Slot) => void }) {
  const squad = useTeamStore(s => s.squads.find(row => row.id === preset.squadId))
  const actor = useTeamStore(s => s.actors.find(a => a.enabled && a.id === preset.actorId))
  const canCreateLine = useTeamStore(s => s.teams.find(team => team.id === s.activeTeamId)?.role !== 'member')
  const lines = (data.planning?.lines ?? []).filter(line => !line.archivedAt)
  const line = lines.find(l => preset.direction === 'line:' + l.id || preset.direction === l.name)
  const versions = data.versions.filter(v => v.state === 'open')
  const [defaults] = useState(() => ({
    state: state ?? (REQUIREMENT_STATES.some(s => s.id === preset.state) ? preset.state : 'backlog'),
    plannedDate, category: typeOf(preset.category),
    priority: preset.priority === 'all' ? 'medium' : preset.priority,
    businessLineId: line?.id || 0, assignee: actor?.displayName || '', assigneeActorId: actor?.id,
    ...templateBody(typeOf(preset.category)),
  }))
  const form = useRequirementDraft(versions.find(v => v.id === preset.targetVersionId)?.id || 0, data.projects,
    undefined, line?.name, squad?.id, defaults, stored)
  const { draft, update, initial, links, save, busy, dirty } = form
  const type = typeOf(draft.category)
  const [customLine, setCustomLine] = useState(stored?.customLine ?? false)
  const [decision, setDecision] = useState(stored?.decision)
  const [importing, setImporting] = useState(false)
  const [conflict, setConflict] = useState(false)
  const lane = REQUIREMENT_STATES.find(s => s.id === requestedLane)
  const current = REQUIREMENT_STATES.find(s => s.id === draft.state)
  const [footer, setFooter] = useState<HTMLDivElement | null>(null)
  const [pendingRefresh, setPendingRefresh] = useState(false)
  const [created, setCreated] = useState(false)
  const [persisted, setPersisted] = useState(!!stored)
  const [attempted, setAttempted] = useState(false)
  const [attributes, setAttributes] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  const version = versions.find(v => v.id === draft.versionId)
  const date = draft.plannedDate || ''
  const invalid = !!version && outside(date, version)
  const range = [draft.versionId, version?.startDate, version?.releaseDate, date].join('/')
  const method = decision?.range === range ? decision.method : undefined
  const choose = (method: Method) => setDecision(method ? { range, method } : undefined)
  const selected = lines.find(l => l.id === draft.businessLineId)
  const direction = customLine && canCreateLine ? clean(draft.direction) : selected?.name
  const island = useComposeIsland({
    form, type, stored, direction: direction ?? '', plannedDate: resolveDate(date, version, method),
    active: visible && !importing && !created, blocked: conflict || busy || pendingRefresh,
    onImport: isLocalGitAvailable() ? () => setImporting(true) : undefined,
    onOpen: id => {
      setCreated(true)
      savePoolDrafts(storageKey, others)
      onCreated(id, true)
    },
  })
  const { assistantId, assistantChecks } = island.snapshot
  const edited = dirty || customLine || !!decision || !!stored || !!assistantId
  const pending = busy || pendingRefresh || island.busy
  const blocked = conflict || island.locked
  const noLine = !lines.length && !canCreateLine
  const noTitle = !clean(draft.title)
  const noBody = !canSaveDocument(draft)
  const retry = useRef<{ draft: typeof draft; links: typeof links; decision: typeof decision; key?: string }>({
    draft, links, decision, key: stored?.retryKey,
  })

  const snapshot = (): PoolDraft => ({ draft, links, customLine, decision, assistantId, assistantChecks, retryKey: retry.current.key })
  function switchDraft(index: number) {
    const preserved = others.filter((_, i) => i !== index)
    if (edited) preserved.unshift(snapshot())
    activate({ active: others[index], others: preserved })
  }
  function resolve(move: boolean) {
    if (move && requestedDate) { update({ plannedDate: requestedDate }); choose(undefined) }
    else if (move && lane) update({ state: lane.id })
    setConflict(false)
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }))
  }

  useLayoutEffect(() => {
    if (!visible || importing) return
    setCreated(false)
    setAttributes(false)
    title.current?.focus({ preventScroll: true })
  }, [visible, importing])

  // Compare only on entry. Editing the date after choosing must not reopen the prompt.
  useLayoutEffect(() => {
    setConflict(visible && !created && edited && !!((requestedDate && requestedDate !== date) || (lane && lane.id !== draft.state)))
    if (!visible) {
      setImporting(false)
      if (!edited && others.length) switchDraft(0)
    }
  }, [visible, requestedLane, requestedDate])

  useLayoutEffect(() => {
    if (!visible || created) return
    onEdits?.(edited || !!others.length)
    const previous = retry.current
    if (previous.draft !== draft || previous.links !== links || previous.decision !== decision) {
      retry.current = { draft, links, decision }
    }
    setPersisted(savePoolDrafts(storageKey, edited ? [snapshot(), ...others] : others))
  }, [storageKey, visible, created, draft, links, customLine, decision, edited, onEdits, assistantId, assistantChecks])

  async function discard() {
    if (island.locked || pending) return
    await island.clear()
    savePoolDrafts(storageKey, others)
    onCancel()
  }

  async function create() {
    if (pending || created || conflict || island.submitted()) return
    setAttempted(true)
    if (noTitle || !direction || noBody) {
      setAttributes(false)
      island.showPaper()
      requestAnimationFrame(() => {
        const field = noTitle ? title.current : paper.current?.querySelector<HTMLElement>(
          !direction ? '[data-business-line]' : '[contenteditable=true]')
        field?.focus({ preventScroll: true })
        if (field?.isContentEditable) {
          const first = field.querySelector('p')
          if (first) window.getSelection()?.collapse(first, 0)
        }
        const target = noBody && direction && !noTitle ? paper.current?.querySelector('[data-body-error]') : field
        target?.scrollIntoView({ block: 'nearest' })
      })
      return
    }
    if ((draft.versionId && !version) || (invalid && !method)) {
      if (island.enabled) island.showProperties()
      else setAttributes(true)
      return
    }
    const token = generation()
    const key = retry.current.key ??= crypto.randomUUID()
    setPersisted(savePoolDrafts(storageKey, [snapshot(), ...others]))
    const id = await save(input => WorkspaceAdapter.saveRequirement({
      ...input, title: clean(input.title), category: type, direction, plannedDate: resolveDate(date, version, method),
    }, key))
    if (!id || generation() !== token) return
    // A second mount may already have resumed and edited this draft while the request was in flight.
    const saved = readPoolDrafts(storageKey)
    if (saved.some(row => row.retryKey === key)) savePoolDrafts(storageKey, saved.filter(row => row.retryKey !== key))
    retry.current.key = undefined
    setPendingRefresh(true)
    setCreated(true)
    // A committed requirement must not be retried if optional conversation cleanup fails.
    await island.clear().catch(() => undefined)
    island.reset()
    const refreshed = await useWorkspace.getState().reload().then(() => true, () => false)
    if (generation() === token) {
      setPendingRefresh(false)
      onCreated(id, refreshed)
    }
  }

  return <section className={styles.panel} aria-label={t('新建需求')} hidden={!visible} aria-busy={pending}
    data-workspace-dirty={pending || (edited && !created && !persisted)} onKeyDown={island.onKeyDown}>
    <PoolComposeHeader {...{ paneToggle, pending, conflict, edited, persisted, importing, attributes, setImporting, setAttributes, onStash }}
      assistant={island.enabled} locked={island.locked} onDiscard={discard} />
    {importing ? <>
      <ScrollArea className="min-h-0 flex-1" viewportProps={{ size: 0, className: pool.body }}>
        <DocumentImport current={draft} footer={footer} onOpenSettings={onBrowserSettings} onApply={fields => {
          update({ ...fields, bodyDocument: JSON.stringify(requirementDocument({ ...draft, ...fields }, true)) })
          setImporting(false)
        }} />
      </ScrollArea>
      <div className={pool.footer} ref={setFooter} />
    </> : <form noValidate className={styles.form + ' ' + dock.layout} data-dock={island.enabled} data-attributes={!island.enabled && attributes}
      onSubmit={event => {
        event.preventDefault()
        if (document.activeElement?.closest('[data-assistant-host]')) return
        if (island.canSubmit) void create()
        else island.showProperties()
      }}>
      <ScrollArea inert={island.modal} className={styles.paper} viewportProps={{ size: 0 }}>
        <div className={styles.manuscript} ref={paper}>
          {conflict && <DraftConflict day={!!requestedDate} original={requestedDate ? date : current?.label ?? ''}
            requested={requestedDate ?? lane?.label ?? ''} onKeep={() => resolve(false)} onMove={() => resolve(true)}
            onSeparate={() => activate({ plannedDate: requestedDate, state: lane?.id, others: [snapshot(), ...others] })} />}
          <fieldset disabled={pending || blocked} className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className={styles.types} role="group" aria-label={t('需求类型')}>
                {creationTypes.map(option => {
                  const Icon = icons[option.value]
                  return <button key={option.value} type="button" aria-pressed={type === option.value} onClick={() => update({ category: option.value })}>
                    <Icon size={13} aria-hidden />{option.label}
                  </button>
                })}
              </div>
              <OtherDrafts drafts={others} onSelect={switchDraft} disabled={pending || blocked} />
            </div>
            <input id={visible ? 'request-title' : undefined} ref={title} className={styles.title} required aria-label={t('需求标题')}
              value={draft.title} placeholder={t('需求标题')} aria-invalid={attempted && noTitle}
              onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                paper.current?.querySelector<HTMLElement>(direction ? '[contenteditable=true]' : '[data-business-line]')?.focus()
              } }}
              onChange={e => update({ title: e.target.value })} />
            {attempted && noTitle && <p role="alert" className={styles.error}>{t('请填写需求标题')}</p>}
            <div className={styles.line}>
              {customLine && canCreateLine ? <>
                <Input data-business-line autoFocus aria-label={t('新业务线名称')} className="h-8 min-w-0 flex-1 text-xs" required
                  placeholder={t('新业务线名称')} value={draft.direction} aria-invalid={attempted && !direction}
                  onChange={e => update({ direction: e.target.value, businessLineId: 0 })} />
                <Button type="button" size="xs" variant="ghost" onClick={() => {
                  update({ direction: '', businessLineId: 0 })
                  setCustomLine(false)
                }}>{t('改选已有')}</Button>
              </> : <Select aria-label={t('业务线')} className={styles.lineChoice} value={String(selected?.id ?? 0)}
                disabled={noLine || pending || blocked} onValueChange={id => {
                  setCustomLine(id === 'create')
                  update({ businessLineId: Number(id) || 0, direction: lines.find(l => l.id === +id)?.name || '' })
                }}>
                <SelectTrigger aria-label={t('业务线')} data-business-line aria-required aria-invalid={attempted && !direction}>
                  <GitBranch size={13} aria-hidden />{t('业务线')}<SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0" disabled>{t('请选择')}</SelectItem>
                  {lines.map(item => <SelectItem key={item.id} value={String(item.id)} textValue={item.name}>{item.name}</SelectItem>)}
                  {canCreateLine && <SelectItem value="create">{t('新建业务线…')}</SelectItem>}
                </SelectContent>
              </Select>}
              {(noLine || (attempted && !direction)) && <span role="alert" className={styles.error}>
                {noLine ? t('请联系管理员创建业务线') : customLine && canCreateLine ? t('请填写新业务线名称') : t('请选择业务线')}
              </span>}
            </div>
          </fieldset>
          {island.slot}
          {attempted && noBody && <p role="alert" className={styles.error} data-body-error>{t('请补充需求描述，模板标题不计入正文。')}</p>}
          {visible && <RequirementComposer embedded initial={initial.draft} draft={draft} busy={pending || blocked} actions={null}
            onChange={update} onReady={island.onReady} template={type} />}
        </div>
      </ScrollArea>
      {island.inspector(<PoolComposeRail {...{ data, form, version, invalid, method, choose, pending, blocked }}
        floating={island.enabled} />)}
    </form>}
    {island.dock}
  </section>
}
