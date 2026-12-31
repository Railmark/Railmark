'use client'

import { useEffect, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { capabilityCenter, type CapabilityGrant, type CenterSnapshot } from '@/lib/capabilities/client'
import { generation } from '@/lib/cloud/scope'
import { t } from '@/lib/i18n'
import { useSession } from './context'

export function CapabilityControls() {
  const view = useSession()
  const { session } = view
  const { runId, stages, stageIndex } = session
  const stage = stages[stageIndex]
  const [open, setOpen] = useState(false)
  const [grant, setGrant] = useState<CapabilityGrant>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const action = useRef(false)
  const sequence = useRef(0)
  const epoch = useRef(generation())

  function update(snapshot: CenterSnapshot) {
    setGrant(snapshot.grants.find(row => row.runId === runId && row.actorId === String(stage.actorId)))
  }

  useEffect(() => {
    if (!open) return
    let active = true
    async function refresh() {
      if (action.current || epoch.current !== generation()) return
      const id = ++sequence.current
      try {
        const snapshot = await capabilityCenter()
        if (active && id === sequence.current) update(snapshot)
      } catch {
        if (active && id === sequence.current) {
          setGrant(undefined)
          setError(t('本机授权状态读取失败。'))
        }
      }
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 2500)
    return () => { active = false; clearInterval(timer) }
  }, [open, runId, stage.actorId])

  async function control(command: 'resume' | 'pause' | 'takeover' | 'revoke') {
    if (!grant || action.current || epoch.current !== generation()) return
    action.current = true
    sequence.current++
    setBusy(true)
    setError('')
    try {
      if (command === 'revoke') {
        await view.send('', 'abort')
        setOpen(false)
      } else update(await capabilityCenter({ action: command, id: grant.id }))
    } catch {
      setError(t('本机控制请求未确认，请核对当前步骤。'))
    } finally {
      action.current = false
      setBusy(false)
    }
  }

  return <Popover open={open} onOpenChange={next => { setOpen(next); setError(''); setGrant(undefined) }}>
    <PopoverTrigger>
      <Button size="icon-sm" variant="ghost" aria-label={t('本机操作控制')} title={t('本机操作控制')}><ShieldCheck /></Button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[min(22rem,90vw)]">
      <PopoverTitle>{t('本机操作控制')}</PopoverTitle>
      <div className="grid gap-2 pt-2 text-xs">
        <strong>{stage.title}</strong>
        {grant ? <>
          <p role="status" className="wrap-anywhere">
            {grant.paused ? t('已暂停') : t('本轮已授权')} · {grant.targets.join('、')}
          </p>
          <p className="text-muted">{t('接手后停止自动输入。停止任务不会撤回已发生的操作。')}</p>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => control(grant.paused ? 'resume' : 'pause')}>
              {grant.paused ? t('继续') : t('暂停')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => control('takeover')}>{t('接手')}</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => control('revoke')}>{t('停止任务')}</Button>
          </div>
        </> : !error && <p role="status">{t('此节点暂无生效的本机授权。')}</p>}
        {error && <span role="alert">{error}</span>}
      </div>
    </PopoverContent>
  </Popover>
}
