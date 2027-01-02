import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import { openSession } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'

export function DecisionInbox({ sessions }: { sessions: CollabSession[] }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!sessions.length) return
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [sessions.length])
  return sessions.map(s => {
    const start = s.messages.find(m => m.id === s.gate?.id)?.createdAt ?? s.updatedAt
    return <div key={s.id} className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs text-warning-soft-foreground">{t('协作确认')}</span>
          <OverflowTip as="strong" className="min-w-0 flex-1 truncate text-sm">{s.name}</OverflowTip>
        </div>
        <OverflowTip as="p" className="mt-1 truncate text-sm">{s.gate?.reason}</OverflowTip>
        <p className="mt-1 text-xs text-muted">{s.requirementKey} · {t('已等待 {0} 分钟', Math.max(0, Math.floor((now - Date.parse(start)) / 60000)))}</p>
      </div>
      <Button size="xs" className="rounded-full" onClick={() => openSession(s.id, undefined, s.gate?.id)}>{t('前往确认')}</Button>
    </div>
  })
}
