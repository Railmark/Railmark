import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { OverflowTip } from '@/components/ui/tip'
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTeamStore } from '@/lib/cloud/team-store'
import { scopeKey } from '@/lib/cloud/scope'
import { launch } from '@/lib/collab/store'
import { activeSession } from '@/lib/collab/launch'
import { messageText } from '@/lib/collab/message-text'
import { FlowPreview, launchSummary, useFlowPreview } from './flow-preview'
import styles from './flow-preview.module.scss'
import { effectivePreferences, isArchived, queueKey, readPreferences } from '@/lib/collab/queue-preferences'
import { useWorkspace as useData } from '@/lib/workspace-store'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import type { Requirement } from '@/lib/mygo'
import { useHasWorkspaceHeader, WorkspaceHeaderSlot } from '../shell/workspace-header-layout'
import { actorName, statusLabel, useWorkspace } from './context'
import { GroupAvatar } from './group-avatar'
import { collabFlows, frozenRequirement } from './new-collab-flows'

export function useHasStartableRequirement() {
  return useData(({ data }) => {
    if (!data) return false
    const frozen = frozenRequirement(data.versions)
    return data.requirements.some(req => !req.parentId && !frozen(req))
  })
}

export function NewCollabHeader() {
  const hasHeader = useHasWorkspaceHeader()
  return hasHeader ? <WorkspaceHeaderSlot actions={<NewCollab />} /> : null
}

export function NewCollab({ compact, onEnter }: { compact?: boolean, onEnter?: () => void }) {
  const key = queueKey(useTeamStore(scopeKey), useWorkspace().myActorId)
  return <Picker key={key} storageKey={key} compact={compact} onEnter={onEnter} />
}

type Draft = { name: string, flowId?: number }

function Picker({ storageKey, compact, onEnter }: { storageKey: string, compact?: boolean, onEnter?: () => void }) {
  const view = useWorkspace()
  const data = useData(s => s.data)
  const team = useTeamStore()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [id, setId] = useState<number>()
  const [drafts, setDrafts] = useState<Record<number, Draft>>({})
  const [busy, setBusy] = useState(false)
  const starting = useRef(false)
  const [choosing, setChoosing] = useState(false)
  const [error, setError] = useState('')
  const alive = useRef(false)
  useLayoutEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const selected = data?.requirements.find(item => item.id === id)
  const existing = selected ? view.sessions.filter(s => s.requirementId === id) : []
  const preferences = open ? effectivePreferences(readPreferences(storageKey), view.roomData) : {}
  const frozen = frozenRequirement(data?.versions ?? [])
  const linked = new Set(open ? view.sessions.map(s => s.requirementId) : [])
  const candidates = open ? data?.requirements.filter(r => !r.parentId && (linked.has(r.id) || !frozen(r)) &&
    (r.key + ' ' + r.title).toLowerCase().includes(query.trim().toLowerCase())) : undefined
  const draft: Draft | undefined = selected && (drafts[selected.id] ?? { name: selected.title })
  const options = selected && collabFlows(selected, existing, team.workflows, team.activeTeamId,
    team.squads.find(s => s.id === selected.squadId)?.defaultWorkflowId, draft?.flowId)
  const restriction = selected && frozen(selected) ? t('需求已冻结或不存在')
    : !view.myActorId ? t('当前账号尚未绑定团队成员席位') : ''
  const configuring = !!selected && !restriction && (choosing || !existing.length)

  function pick(next?: number) {
    setId(next)
    setChoosing(false)
    setError('')
  }

  function enter(sessionId: string) {
    if (!alive.current) return
    view.select(sessionId)
    setOpen(false)
    setQuery('')
    onEnter?.()
  }

  function configure() {
    if (!selected || !draft || !options?.preferred) return
    if (draft.flowId === undefined || !options.flow || options.existing) {
      setDrafts(prev => ({ ...prev, [selected.id]: { ...draft, flowId: options.preferred?.id } }))
    }
    setError('')
    setChoosing(true)
  }

  async function start(flowId: number, version: string) {
    if (starting.current || !selected || restriction || !draft?.name.trim()) return
    const current = activeSession(view.sessions, selected.id, flowId)
    if (current) return enter(current.id)
    const team = useTeamStore.getState()
    const flow = team.workflows.find(f => f.enabled && f.teamId === team.activeTeamId && f.id === flowId)
    if (!flow) return setError(t('请先配置可用的编排流'))
    starting.current = true
    setBusy(true)
    setError('')
    try {
      await launch(selected, flow, draft.name, enter, version)
      setDrafts(previous => {
        const next = { ...previous }
        delete next[selected.id]
        return next
      })
    } catch (e) { setError(readableError(e)) }
    finally {
      starting.current = false
      setBusy(false)
    }
  }

  return <>
    <Button size={compact ? 'icon-xs' : 'sm'} className="shrink-0 rounded-full" aria-label={t('新协作')}
      tooltip={t('新协作')} onClick={() => { pick(); setOpen(true) }}>
      <Plus />{!compact && t('新协作')}
    </Button>
    <Dialog open={open} onOpenChange={next => { if (!starting.current) setOpen(next) }}>
      <DialogContent size="md" showCloseButton={!busy} scroll="inside"
        className={configuring && options?.flow && !options.existing ? styles.dialog : undefined}>
        <DialogHeader><DialogTitle>{t('新协作')}</DialogTitle></DialogHeader>
        {configuring && selected && options && draft &&
          <Setup key={selected.id} draft={draft} req={selected} options={options}
            onDraft={draft => { setDrafts(prev => ({ ...prev, [selected.id]: draft })); setError('') }}
            busy={busy} start={start} enter={enter} back={() => pick(existing.length ? selected.id : undefined)}
            cancel={() => setOpen(false)} error={error} />}
        {!configuring && <DialogBody className="grid gap-3 text-[13px]">
          {!selected ? <>
            <label className="grid gap-2 font-medium">{t('从需求池选择需求')}
              <span className="relative flex items-center">
                <Search size={15} className="pointer-events-none absolute start-3 text-muted" />
                <Input type="search" autoFocus className="w-full rounded-full ps-9" placeholder={t('搜索需求名称或编号')}
                  value={query} onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && candidates?.length === 1) {
                      event.preventDefault()
                      pick(candidates[0].id)
                    }
                  }} />
              </span>
            </label>
            <div className="grid min-h-40 content-start">
              {candidates?.map(req => <Button key={req.id} variant="ghost"
                className="h-11 w-full min-w-0 justify-start gap-2 px-2 text-[13px]" onClick={() => pick(req.id)}>
                <span className="max-w-1/4 truncate text-xs text-muted">{req.key}</span>
                <OverflowTip className="min-w-0 flex-1 truncate text-start">{req.title}</OverflowTip>
                {linked.has(req.id) && <span className="text-xs text-accent-soft-foreground">{t('已有会话')}</span>}
                <ChevronRight className="shrink-0 text-muted" />
              </Button>)}
              {!candidates?.length && <p role="status" className="p-6 text-center text-xs text-muted">{t('暂无匹配需求')}</p>}
            </div>
          </> : <>
            <RequirementHeading req={selected} />
            {existing.length > 0 && <>
              <strong className="font-medium">{t('选择已有会话')}</strong>
              {existing.map((s, i) => {
                const last = s.messages.at(-1)
                const workflow = s.workflowSnapshot?.name || team.workflows.find(f => f.id === s.workflowId && f.teamId === team.activeTeamId)?.name
                return <Button key={s.id} variant="ghost" autoFocus={i === 0}
                  className="h-auto w-full min-w-0 justify-start gap-3 px-2 py-2 text-start" onClick={() => enter(s.id)}>
                  <GroupAvatar session={s} size={36} />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate">{s.name}</span>
                    {workflow && <OverflowTip className="truncate text-xs text-muted">{workflow}</OverflowTip>}
                    <span className="truncate text-xs text-muted">{last ? actorName(view, last.actorId) + ' · ' + messageText(last) : s.requirementKey}</span>
                  </span>
                  <span className="text-xs text-muted">{isArchived(s, preferences) ? t('已归档') : statusLabel(s, view.myActorId)}</span>
                  <ChevronRight className="shrink-0 text-muted" />
                </Button>
              })}
            </>}
            {restriction && <p role="status" className="text-xs text-muted">{restriction}</p>}
            {!restriction && (options?.available.length ?
              <Button variant="secondary" size="sm" onClick={configure}>{t('选择编排流')}<ChevronRight /></Button>
              : <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" className="text-xs text-muted">{t('尚未启用自动化流程')}</p>
                  <Button variant="secondary" size="xs" onClick={() => { setOpen(false); onEnter?.(); useData.getState().openTeam('team-workflow') }}>
                    {t('前往团队与 AI')}
                  </Button>
                </div>)}
          </>}
        </DialogBody>}
        {!configuring && <DialogFooter>
          {!selected && <Button variant="ghost" size="sm" className="me-auto" onClick={() => { setOpen(false); onEnter?.(); view.openPool() }}>{t('前往需求池')}</Button>}
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => selected ? pick() : setOpen(false)}>
            {selected ? t('返回') : t('取消')}
          </Button>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
  </>
}

function RequirementHeading({ req }: { req: Requirement }) {
  return <div className="rounded-xl bg-default px-3 py-2 font-medium wrap-anywhere">
    <span className="me-2 text-xs text-muted">{req.key}</span>{req.title}
  </div>
}

function Setup({ req, draft, options, onDraft, busy, start, enter, back, cancel, error }: {
  req: Requirement, draft: Draft, options: ReturnType<typeof collabFlows>, onDraft: (draft: Draft) => void,
  busy: boolean, start: (id: number, version: string) => void, enter: (id: string) => void,
  back: () => void, cancel: () => void, error: string
}) {
  const formId = useId()
  const { available, preferred, flow, existing } = options
  const result = useFlowPreview(req, existing ? undefined : flow)
  const version = result?.preview?.workflowSnapshot.version
  const problem = !flow ? t(available.length ? '指定工作流已停用或不存在' : '请先配置可用的编排流') : ''

  const fields = <>
    <RequirementHeading req={req} />
    {!existing && <label className="grid gap-1">{t('会话名称')}
      <Input autoFocus className="rounded-full" value={draft.name} readOnly={busy} required
        onChange={event => onDraft({ ...draft, name: event.target.value })} />
    </label>}
    {(flow || available.length > 0) && <div className="grid gap-1">
      <span>{t('编排流')}</span>
      <Select aria-label={t('编排流')} disabled={busy} value={flow ? String(flow.id) : ''}
        onValueChange={id => onDraft({ ...draft, flowId: Number(id) })}>
        <SelectTrigger className="w-full rounded-full"><SelectValue><span className="truncate">{flow?.name ?? t('选择编排流')}</span></SelectValue></SelectTrigger>
        <SelectContent>
          {existing && flow && <SelectItem value={String(flow.id)} disabled>{flow.name} · {t('已有会话')}</SelectItem>}
          {available.map(f => <SelectItem key={f.id} value={String(f.id)} textValue={f.name}>
            {f.name}{f === preferred && ' · ' + t('推荐')}
          </SelectItem>)}
        </SelectContent>
      </Select>
    </div>}
  </>

  return <>
    <DialogBody className="text-[13px]">
      <form id={formId} className="grid min-w-0 gap-3" onSubmit={e => {
        e.preventDefault()
        if (busy) return
        if (existing) enter(existing.id)
        else if (version && flow) start(flow.id, version)
      }}>
        {!existing && flow ? <FlowPreview result={result}>{fields}</FlowPreview> : fields}
        {existing && <p role="status" className="wrap-anywhere text-muted">{t('已有会话')} · {existing.name}</p>}
        {!existing && (error || problem) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="alert" className="text-xs text-danger">{displayError(problem || error)}</p>
            {!flow && !available.length && (
              <Button type="button" size="xs" variant="secondary" onClick={() => { cancel(); useData.getState().openTeam('team-workflow') }}>
                {t('前往团队与 AI')}
              </Button>
            )}
          </div>
        )}
      </form>
    </DialogBody>
    <DialogFooter className={styles.footer}>
      {result?.plan && <p role="status">{launchSummary(result.plan)}</p>}
      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={cancel}>{t('取消')}</Button>
      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={back}>{t('返回')}</Button>
      <Button type="submit" form={formId} size="sm" disabled={busy || (!existing && (!version || !draft.name.trim()))} className="rounded-full">
        {busy ? t('正在启动协作') : existing ? t('进入已有会话') : t('开始协作')}
      </Button>
    </DialogFooter>
  </>
}
