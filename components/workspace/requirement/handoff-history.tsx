'use client'

import { ChevronDown, ChevronRight, History } from 'lucide-react'
import { useState } from 'react'
import type { Handoff } from '../../../lib/planning/types'
import { displayDate } from '../../../lib/workspace-data'
import { HandoffQuestions } from './handoff-review'
import styles from './handoff.module.scss'

export const handoffActions: Record<string, string> = {
  submit: '发起确认', draft: '暂存结论', return: '退回补充', confirm: '最终确认',
  continue: '继续研发', transfer: '转交', cancel: '取消',
}

export function handoffActor(event: Handoff) {
  const { actorId, actorName, action } = event
  if (!actorId) return actorName || '未署名'
  const product = ['confirm', 'draft', 'return'].includes(action)
  const engineer = action === 'submit' || action === 'continue'
  const role = product ? '产品' : engineer ? '研发' : '操作人'
  return role + ' · ' + actorName + ' #' + actorId
}

export function HandoffContext({ event }: { event: Handoff }) {
  return (
    <dl className="space-y-2.5">
      {event.reason && <div>
        <dt className="text-xs text-muted">{event.action === 'return' ? '退回原因' : '转交说明'}</dt>
        <dd className="mt-0.5 whitespace-pre-wrap">{event.reason}</dd>
      </div>}
      <div>
        <dt className="text-xs text-muted">当时的拆分摘要</dt>
        <dd className="mt-0.5 whitespace-pre-wrap">{event.summary}</dd>
      </div>
    </dl>
  )
}

function HistoryEvent({ event }: { event: Handoff }) {
  const [open, setOpen] = useState(false)
  return (
    <li data-action={event.action}>
      <details onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>
          <span className="flex items-center gap-1">
            <span className="font-medium">{handoffActions[event.action] ?? '更新记录'}</span>
            <time className="ms-auto text-xs text-muted" dateTime={event.createdAt}>{displayDate(event.createdAt, 'time')}</time>
            <ChevronRight aria-hidden="true" className="size-3.5 text-muted" />
          </span>
          <span className="mt-1 block text-xs text-muted">
            {handoffActor(event)} · 第 {event.revision} 版
          </span>
        </summary>
        {open && <div className="mt-2 space-y-2 rounded-lg bg-surface-secondary p-3 text-xs">
          <p>产品 #{event.productActorId || '待转交'} · 研发 #{event.engineerId || '待转交'}{event.local && ' · 本地记录'}</p>
          <HandoffContext event={event} />
          <HandoffQuestions archived questions={event.questions} />
        </div>}
      </details>
    </li>
  )
}

export function HandoffHistory({ history }: { history: Handoff[] }) {
  const [open, setOpen] = useState(true)
  return (
    <section className={styles.records} aria-label="交接记录">
      <button type="button" className="flex w-full items-center gap-2 py-2 text-sm font-semibold"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <History aria-hidden="true" className="size-4" />
        交接记录 · {history.length}
        <ChevronDown aria-hidden="true" className={open ? 'ms-auto size-4' : 'ms-auto size-4 -rotate-90'} />
      </button>
      {open && <ol>{history.map((event, index) => (
        <HistoryEvent key={event.createdAt + ':' + index} event={event} />
      )).reverse()}</ol>}
    </section>
  )
}
