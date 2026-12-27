import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronDown } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useTeamStore } from '@/lib/cloud/team-store'
import { scopeKey, generation } from '@/lib/cloud/scope'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { claimConsult, consultKey, consultTargets, readConsultQueue, type ConsultItem } from '@/lib/collab/guest-consult'
import { consultDelivery, consultShareText } from '@/lib/collab/consult-delivery'
import { finishGuest, GuestNotStarted, runGuest } from '@/lib/collab/guest-run'
import { t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import type { useSession } from './context'
import { validateConsultItem } from './consult-options'
import { nodeConsultationStatus } from '@/lib/collab/consultation'
import { consultationText } from '@/lib/collab/consultation-reference'

export function useConsultDesk(view: ReturnType<typeof useSession>, dock: boolean) {
  const { session, room, myActorId } = view
  const desktop = useIsDesktopRuntime()
  const key = consultKey(useTeamStore(scopeKey), myActorId, session.id)
  const [list, setList] = useState(() => readConsultQueue(key))
  const [active, setActive] = useState<string>()
  const [error, setError] = useState('')
  const pending = useRef(false)
  const targets = consultTargets(view, desktop && !dock)
  const latest = useRef<{ view: typeof view, targets: typeof targets, key: string } | null>(null)
  useLayoutEffect(() => {
    latest.current = { view, targets, key }
    return () => { latest.current = null }
  }, [view, targets, key])
  const [expanded, expand] = useState(false)
  const entries = useMemo(() => list.map(item => {
    const state = item.guest ? undefined : nodeConsultationStatus(session, myActorId, item)
    const closed = state === 'canceled' ? t('已取消咨询') : state === 'answered' ? t('已完成')
      : state === 'stale' ? t('咨询已更新，请核对最新消息') : undefined
    return { item, closed }
  }), [list, session, myActorId])
  const count = entries.filter(({ item, closed }) => !closed && (item.state === 'queued' || item.state === 'running')).length
  useEffect(() => {
    if (dock) return
    function sync(event: Event) {
      if ((event instanceof StorageEvent ? event.key : (event as CustomEvent).detail) === key) setList(readConsultQueue(key))
    }
    setList(readConsultQueue(key))
    window.addEventListener('railmark:consults', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('railmark:consults', sync)
    }
  }, [key, dock])

  function save(next: ConsultItem[]) {
    localStorage.setItem(key, JSON.stringify(next))
    window.dispatchEvent(new CustomEvent('railmark:consults', { detail: key }))
  }

  function update(item: ConsultItem, change?: Partial<ConsultItem>) {
    const rows = readConsultQueue(key)
    save(rows.flatMap(row => row.id !== item.id ? [row] : change ? [{ ...row, ...change }] : []))
  }

  async function submit(item: ConsultItem, action: 'send' | 'remove' | 'share' | 'queue', accepted?: () => void) {
    if (pending.current) return
    const token = generation()
    pending.current = true
    setActive(item.id)
    setError('')
    let claimed = false
    let recoveringGuest = false
    try {
      if (action === 'remove') return update(item)
      if (action === 'share') {
        const current = readConsultQueue(key).find(row => row.id === item.id)
        const text = consultShareText(current, session.id, room, view.roomData?.outbox)
        await view.roomData!.send(session.id, text, undefined, item.id)
        return
      }
      validateConsultItem(view, item, targets)
      const enqueue = action === 'queue'
      const claim = () => {
        const current = latest.current
        if (!current || current.key !== key || generation() !== token || current.view.session.id !== session.id ||
          (accepted && current.view.consultDraft !== view.consultDraft)) throw Error(t('咨询已更新，请核对最新消息'))
        if (!enqueue && current.view.busy) throw Error(t('当前无法发起咨询'))
        const bot = validateConsultItem(current.view, item, current.targets)
        const status = item.guest ? 'send' : nodeConsultationStatus(current.view.session, myActorId, item)
        if (status !== 'send' && status !== 'resume') throw Error(t('咨询已更新，请核对最新消息'))
        const text = consultationText(bot.displayName, item.question, item.part, item.quote)
        return { ...claimConsult(key, item, enqueue, !!accepted), bot, text, resumeId: status === 'resume' ? item.id : undefined }
      }
      const { rows, lookupOnly, resumeId, bot, text } = navigator.locks ? await navigator.locks.request(key, claim) : claim()
      window.dispatchEvent(new CustomEvent('railmark:consults', { detail: key }))
      item = rows[0]
      claimed = true
      accepted?.()
      if (accepted) expand(false)
      if (enqueue) return
      if (item.guest) {
        recoveringGuest = lookupOnly
        const reply = await runGuest(session, bot, item, lookupOnly)
        update(item, { state: 'answered', reply })
        expand(true)
        if (token === generation()) await finishGuest(session.id, item.id)
      } else {
        await view.consult!(session.id, resumeId ? '' : text,
          item.referenceId, resumeId, item.stageId, { openingId: item.id, actorId: item.actorId, ...(item.part && { part: item.part }) })
        update(item)
      }
    } catch (e) {
      const message = readableError(e)
      if (claimed && action === 'send' && readConsultQueue(key).some(row => row.id === item.id && row.state === 'running')) {
        const state = !recoveringGuest && (e instanceof GuestNotStarted || message.includes('[READ_ONLY_BUSY]')) ? 'queued'
          : item.guest && !message.includes('[READ_ONLY_MISSING]') && !message.includes('[READ_ONLY_CHANGED]') ? 'running' : 'failed'
        try { update(item, { state, error: message }); expand(true); return } catch {}
      }
      setError(message)
    } finally {
      pending.current = false
      setActive(undefined)
    }
  }

  function shareStatus(item: ConsultItem) {
    if (!item.guest || !['answered', 'shared'].includes(item.state)) return null
    const state = consultDelivery(item, session.id, room, view.roomData?.outbox)
    if (state === 'available') return <Button size="xs" disabled={!!active}
      onClick={() => submit(item, 'share')}>{t('分享到群聊')}</Button>
    return <span role="status">{state === 'shared' ? t('已分享到群聊') :
      state === 'pending' ? t('分享待同步') : t('分享未送达')}</span>
  }

  const history = !dock && desktop && room?.isMember && !room.readOnly && list.length > 0 && (
    <div className="mb-1 min-h-0 text-xs">
      <Button size="xs" variant="ghost" aria-expanded={expanded} onClick={() => expand(!expanded)}>
        {t('咨询队列')}{count > 0 && ' · ' + count}<ChevronDown className={expanded ? 'rotate-180' : ''} />
      </Button>
      {expanded && <ScrollArea className="max-h-[26cqh]" viewportProps={{ className: 'max-h-[26cqh]' }}>
        <div className="grid gap-2 p-1">
          <p className="text-muted">{t('队列与临时咨询结果仅保存在本机。排队不会调用模型，每次发送须手动确认，可能产生费用。')}</p>
          {entries.map(({ item, closed }) => <section key={item.id} className="grid gap-2 rounded-xl border border-default p-3 text-sm">
            <strong>{item.name} · {item.guest ? t('临时 Bot') : t('节点咨询')}</strong>
            <p className="whitespace-pre-wrap wrap-anywhere">{item.question}</p>
            {item.quote && <p className="text-xs text-muted whitespace-pre-wrap wrap-anywhere">{item.quote}</p>}
            {item.reply && <p className="whitespace-pre-wrap wrap-anywhere">{item.reply}</p>}
            {closed ? <span role="status">{closed}</span> : item.error && <p className="text-danger">{item.error}</p>}
            {!closed && item.state === 'running' && item.id === active && <span>{t('等待答复')}</span>}
            <div className="flex flex-wrap gap-2">
              {!closed && item.state === 'queued' && <Button size="xs" disabled={!!active || view.busy}
                onClick={() => submit(item, 'send')}>{t('手动发送')}</Button>}
              {!closed && item.id !== active && !item.guest && ['failed', 'running'].includes(item.state) && <Button size="xs" disabled={!!active || view.busy}
                onClick={() => submit(item, 'send')}>{t('咨询失败，重新发送')}</Button>}
              {item.id !== active && item.state === 'running' && item.guest && <Button size="xs" disabled={!!active || view.busy}
                onClick={() => submit(item, 'send')}>{t('找回原结果')}</Button>}
              {shareStatus(item)}
              <Button size="xs" variant="ghost" disabled={!!active} onClick={() => submit(item, 'remove')}>
                {item.state === 'queued' ? t('撤销排队') : t('移除本机记录')}
              </Button>
            </div>
          </section>)}
        </div>
      </ScrollArea>}
    </div>
  )
  return { history, targets, active, error, submit, clearError: () => setError('') }
}
