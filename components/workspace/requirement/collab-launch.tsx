'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { MessagesSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useTeamStore } from '@/lib/cloud/team-store'
import { useCollabList, launch, openSession, useCollab } from '@/lib/collab/store'
import { currentMember } from '@/lib/collab/plan'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import type { Requirement } from '@/lib/mygo'
import { PiInstall } from '../team/pi-install'
import { FlowPreview, useFlowPreview } from '../collab/flow-preview'
import { FlowStateAction } from '../collab/flow-state-action'
import { requirementStateLabel } from '@/lib/constants'

export function useRequirementSession(id: number) {
  const sessions = useCollabList().filter(s => s.requirementId === id)
  return sessions.find(s => s.status !== 'completed') ?? sessions[0]
}

export function CollabLaunch({ requirement: req, stage, secondary, onLeave = navigate => navigate() }: {
  requirement: Requirement, stage?: boolean, secondary?: boolean, onLeave?: (navigate: () => void) => void
}) {
  const state = useTeamStore()
  const { member } = currentMember(state)
  const offline = useCollab(s => s.offline)
  const session = useRequirementSession(req.id)
  const flows = state.workflows.filter(w => w.enabled && w.teamId === state.activeTeamId)
  const recommended = [req.workflowId, state.squads.find(s => s.id === req.squadId)?.defaultWorkflowId,
    flows.find(w => w.isDefault)?.id].map(id => flows.find(w => w.id === id)).find(Boolean) ?? flows[0]
  const [choice, setChoice] = useState<number>()
  const [name, setName] = useState(req.title)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const flow = flows.find(w => w.id === choice) ?? recommended
  const matches = flows.filter(item => item.nodes.some(node => node.data.kind === 'trigger' && node.data.triggerState === req.state))
  const result = useFlowPreview(req, open ? flow : undefined)
  const version = result?.preview?.workflowSnapshot.version
  const guard = useRef<typeof onLeave | undefined>(onLeave)
  useLayoutEffect(() => {
    guard.current = onLeave
    return () => { guard.current = undefined }
  }, [onLeave])

  const active = session && session.status !== 'completed'
  if (active || (session && !matches.length)) {
    const stage = session.stages[session.stageIndex]
    const owner = state.actors.find(a => a.id === session.gate?.ownerActorId)
    const label = session.status === 'completed' ? t('已完成 · 查看协作') : session.status === 'failed' ? t('执行中断 · 查看协作')
      : session.gate ? offline ? t('仅保存在本机，待同步') : owner?.id === member?.id ? t('待你确认 · 进入协作')
        : t('待 {0} 确认 · 查看协作', owner?.displayName || '—') : t('{0}中 · 进入协作', stage.title)
    return <><Button type="button" size="xs" variant="secondary" className="max-w-full rounded-full" onClick={() => onLeave(() => openSession(session.id))}>
      <i className="size-1.5 shrink-0 rounded-full" style={{ background: session.gate ? 'var(--warning)' :
        session.status === 'running' ? 'var(--success)' : 'var(--muted)' }} /><span className="truncate">{label}</span>
    </Button>
      {session.workflowSnapshot?.stateBinding && <FlowStateAction session={session} />}
    </>
  }

  async function start() {
    if (!flow || busy || !version) return
    setBusy(true)
    setError('')
    try {
      await launch(req, flow, name, id => guard.current?.(() => openSession(id)), version)
      setOpen(false)
    }
    catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }
  return <>
    {session && <Button type="button" size="xs" variant="secondary" className="rounded-full"
      onClick={() => onLeave(() => openSession(session.id))}>{t('已完成 · 查看协作')}</Button>}
    {session?.workflowSnapshot?.stateBinding && <FlowStateAction session={session} />}
    <Popover open={open} onOpenChange={value => {
    if (value) {
      setName(req.title)
      setError('')
      if (!choice && matches.length && (!recommended || !matches.includes(recommended))) setChoice(matches[0].id)
    }
    setOpen(value)
  }}>
    <PopoverTrigger><Button type="button" size="xs" variant={secondary ? 'secondary' : 'default'} className="rounded-full">
      <MessagesSquare aria-hidden />{stage ? t('发起协作') : t('启动协作')}
      {!stage && matches.length > 0 && <span className="text-xs">{t('匹配 {0} 个编排流', matches.length)}</span>}
    </Button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(22rem,calc(100vw-24px))]" viewportClassName="max-h-[75dvh]">
      <form className="grid min-w-0 gap-3 p-1" onSubmit={event => { event.preventDefault(); void start() }}>
        <PopoverTitle>{t('启动协作')}</PopoverTitle>
        <div className="grid min-w-0 gap-1">
          <span className="text-xs text-muted" id="collab-flow">{t('编排流')}</span>
          {flow ? <Select aria-labelledby="collab-flow" value={String(flow.id)} onValueChange={id => { setChoice(Number(id)); setError('') }}>
            <SelectTrigger className="w-full rounded-full"><SelectValue><span className="truncate">{flow.name}</span></SelectValue></SelectTrigger>
            <SelectContent className="max-w-[min(22rem,90vw)]">
              {flows.map(item => <SelectItem key={item.id} value={String(item.id)} textValue={item.name}>
                <div className="grid min-w-0 gap-1 py-1">
                  <span className="truncate">{item.name}{item === recommended && ' · ' + t('推荐')}
                    {matches.includes(item) && ' · ' + requirementStateLabel(req.state)}</span>
                  <span className="truncate text-xs text-muted">{item.nodes.filter(n => n.data.kind !== 'trigger').map(n => n.data.title).join(' → ')}
                    {flow === item && result?.preview && ' · ' + t('共 {0} 道门禁',
                      result.preview.stages.filter(n => n.slot === 'freeze' || n.slot === 'review' || n.approverId).length)}</span>
                </div>
              </SelectItem>)}
            </SelectContent>
          </Select> : <span role="status">{t('请先配置可用的编排流')}</span>}
        </div>
        {flow && <FlowPreview result={result} />}
        <label className="grid gap-1 text-xs text-muted">{t('会话名称')}
          <Input autoFocus className="rounded-full text-foreground" value={name} placeholder={req.title} onChange={e => setName(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        {error.includes('Pi') && <PiInstall refresh={async () => {
          const { detectBotRunnersClient } = await import('@/lib/bot-assist-client')
          if ((await detectBotRunnersClient()).runners.some(r => r.id === 'pi' && r.available)) setError('')
        }} />}
        <Button type="submit" size="sm" className="rounded-full" disabled={!flow || !version || busy}>{t('开始协作')}</Button>
      </form>
    </PopoverContent>
    </Popover>
  </>
}
