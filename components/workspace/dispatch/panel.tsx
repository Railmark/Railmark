'use client'

import { MonitorCog, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useTeamStore, isTeamAdminRole } from '@/lib/cloud/team-store'
import type { TeamActor } from '@/lib/cloud/types'
import { scopeKey } from '@/lib/cloud/scope'
import { loadDispatch, useDispatch } from '@/lib/consult/client'
import { NODES_CHANGED } from '@/lib/consult/device'
import type { DispatchState } from '@/lib/dispatch'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { Devices } from './devices'
import { BotPolicy } from './policy'
import { Budget, Ledger } from './ledger'
import styles from './panel.module.scss'

export interface Controls {
  state: DispatchState
  admin: boolean
  busy: boolean
  perform: (run: () => Promise<unknown>, message: string) => Promise<void>
}

export function DispatchPanel({ bot }: { bot?: TeamActor }) {
  const [open, show] = useState(false)
  const key = useTeamStore(scopeKey)
  const team = useTeamStore(s => s.teams.find(v => v.id === s.activeTeamId))
  return <>
    <Button variant="outline" size="xs" type="button" className="rounded-full" onClick={() => show(true)}
      aria-label={t('执行与额度')} tooltip={t('执行与额度')}>
      <MonitorCog /><span className="hidden lg:inline">{t('执行与额度')}</span>
    </Button>
    <Dialog open={open} onOpenChange={show}>
      <DialogContent size="lg" className="max-w-[min(37rem,calc(100vw-20px))]">
        <DialogHeader><DialogTitle>{t('执行与额度')}</DialogTitle></DialogHeader>
        <DialogBody>
          {team?.source === 'cloud'
            ? <ControlRoom key={key} admin={isTeamAdminRole(team.role)} bot={bot} />
            : <div className="grid gap-2 pb-3 text-sm">
                <strong>{t('本地空间 · 个人额度')}</strong>
                <p className="text-muted">{t('本地咨询由当前桌面端执行。跨设备配对和团队预算仅适用于云端团队。')}</p>
              </div>}
        </DialogBody>
      </DialogContent>
    </Dialog>
  </>
}

function ControlRoom({ bot, admin }: { bot?: TeamActor; admin: boolean }) {
  const [tab, select] = useState(bot ? 'bot' : 'device')
  const view = useDispatch()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function perform(run: () => Promise<unknown>, label: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await run()
      setMessage(label)
      if (tab === 'device') window.dispatchEvent(new Event(NODES_CHANGED))
      await loadDispatch(0, true)
    } catch (e) { setError(readableError(e)) }
    finally { setBusy(false) }
  }
  const props = view?.state && { state: view.state, admin, busy, perform }
  const tabs = [[ 'bot', t('Bot 授权') ], ['device', t('执行设备')], ['budget', t('月度预算')], ['log', t('调用记录')]]
  return <section className={styles.panel} data-admin={admin} onChangeCapture={() => { setMessage(''); setError('') }}>
    <div className="flex items-center gap-1">
      <div className={styles.tabs}>
        {tabs.map(([id, label]) => <button key={id} type="button" disabled={busy} aria-pressed={tab === id}
          onClick={() => { select(id); setMessage(''); setError('') }}>{label}</button>)}
      </div>
      <Button type="button" variant="ghost" size="icon-xs" aria-label={t('刷新')} disabled={busy}
        onClick={() => void perform(async () => {}, '')}><RefreshCw /></Button>
    </div>
    {!view && <div className="h-32 animate-pulse rounded-2xl bg-surface-secondary" aria-busy="true" />}
    {props && <>
      {tab === 'bot' && <BotPolicy {...props} bot={bot} />}
      {tab === 'device' && <Devices {...props} />}
      {tab === 'budget' && <Budget {...props} />}
      {tab === 'log' && <Ledger {...props} />}
    </>}
    <div className={styles.feedback}>
      {error || view?.error ? <p role="alert" className="text-danger">{error || view?.error}</p>
        : <p role="status" className="text-success">{message}</p>}
    </div>
  </section>
}
