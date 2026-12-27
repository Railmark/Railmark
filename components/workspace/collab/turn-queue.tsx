import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { currentTurn, turnQueue, type Instruction } from '@/lib/collab/turn-queue'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { useSession } from './context'
import type { Turn } from './use-turn'

export function TurnQueue({ turn, me }: { turn: Turn, me: NonNullable<Turn['active']>['me'] }) {
  const { session } = useSession()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<Instruction[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = turn.pending

  useEffect(() => {
    if (!open || pending || !currentTurn(session)) return
    let current = true
    setLoading(true)
    void turnQueue(session, me.id, me.teamId, 'list').then(rows => {
      if (current) {
        setItems(rows)
        setError('')
      }
    }).catch(err => {
      if (current) setError(displayError(readableError(err)))
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [session, open, me, pending, turn.queued])

  useEffect(() => {
    if (turn.queued?.key === turn.active?.key && turn.queued) setItems(turn.queued.items)
  }, [turn.queued, turn.active?.key])

  const title = t('查看本轮队列')
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger>
      <Button size="xs" variant="ghost" aria-label={title}>
        {title}{items.length > 0 && ' · ' + items.length}
      </Button>
    </PopoverTrigger>
    <PopoverContent isNonModal side="top" align="end" className="w-[min(26rem,90vw)]">
      <PopoverTitle>{title}</PopoverTitle>
      {!items.length && !error && <p role="status" className="text-xs text-muted">
        {loading ? t('正在加载…') : t('暂无追加消息或纠偏指令')}
      </p>}
      {!!items.length && <ScrollArea viewportProps={{ className: 'max-h-[min(240px,40dvh)]', tabIndex: 0 }}>
        {items.map(item => <div key={item.id} className="flex items-start gap-2 py-1 text-xs">
          <span className="min-w-0 flex-1 wrap-anywhere">{t(item.action === 'steer' ? '纠偏' : '追加消息')} · {item.text}</span>
          {item.actorId === me.id && <Button size="xs" variant="ghost" className="sticky top-0 shrink-0" disabled={pending}
            onClick={() => { setOpen(false); void turn.submit(item) }}>{t('撤销补充')}</Button>}
        </div>)}
      </ScrollArea>}
      {error && <p role="alert" className="text-xs text-danger wrap-anywhere">{error}</p>}
    </PopoverContent>
  </Popover>
}
