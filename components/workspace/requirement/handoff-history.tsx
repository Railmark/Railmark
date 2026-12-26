'use client'

import { t } from '@/lib/i18n'
import { ChevronRight, History } from 'lucide-react'
import { useId, useState } from 'react'
import type { Handoff } from '@/lib/planning/types'
import { displayDate } from '@/lib/workspace-data'
import { HandoffQuestions } from './handoff-review'
import styles from './handoff.module.scss'

export const handoffActions: Record<string, string> = {
  get submit() { return t('发起确认') }, get draft() { return t('暂存结论') }, get return() { return t('退回补充') }, get confirm() { return t('最终确认') },
  get continue() { return t('继续研发') }, get transfer() { return t('转交') }, get cancel() { return t('取消') },
}

export function handoffActor(event: Handoff) {
  const { actorId, actorName, action } = event
  if (!actorId) return actorName || t('未署名')
  const product = ['confirm', 'draft', 'return'].includes(action)
  const engineer = action === 'submit' || action === 'continue'
  const role = product ? t('产品') : engineer ? t('研发') : t('操作人')
  return role + ' · ' + actorName + ' #' + actorId
}

export function HandoffContext({ event }: { event: Handoff }) {
  return (
    <dl className="space-y-2.5">
      {event.reason && <div>
        <dt className="text-xs text-muted">{event.action === 'return' ? t('退回原因') : t('转交说明')}</dt>
        <dd className="mt-0.5 whitespace-pre-wrap">{event.reason}</dd>
      </div>}
      <div>
        <dt className="text-xs text-muted">{t('当时的拆分摘要')}</dt>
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
          <span className="flex flex-wrap items-center gap-1">
            <span className="font-medium">{handoffActions[event.action] ?? t('更新记录')}</span>
            <time className="ms-auto text-xs text-muted" dateTime={event.createdAt}>{displayDate(event.createdAt, 'time')}</time>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{handoffActor(event)} {t('· 第 {0} 版', event.revision)}</span>
            <span className="text-accent-soft-foreground">{open ? t('收起') : t('查看记录')}</span>
          </span>
        </summary>
        {open && <div className="mt-2 space-y-2 rounded-2xl bg-surface-secondary p-3 text-xs">
          <p>{t('产品 #')}{event.productActorId || t('待转交')} {t('· 研发 #')}{event.engineerId || t('待转交')}{event.local && t(' · 本地记录')}</p>
          <HandoffContext event={event} />
          <HandoffQuestions archived questions={event.questions} />
        </div>}
      </details>
    </li>
  )
}

export function HandoffHistory({ history }: { history: Handoff[] }) {
  const [open, setOpen] = useState(!!history.length)
  const id = useId()
  return (
    <section className={styles.records} aria-label={t('交接记录')}>
      <button type="button" className={styles.toggle} aria-controls={id}
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <History aria-hidden="true" className="size-4" />
        {t('交接记录 ·')} <span className="text-xs font-normal text-muted">{history.length}</span>
        <ChevronRight aria-hidden="true" className="ms-auto size-4 shrink-0" />
      </button>
      <div hidden={!open} id={id}>
        {!history.length && <p className="py-2 text-xs text-muted">{t('暂无交接记录')}</p>}
        <ol>{history.map((event, index) => (
          <HistoryEvent key={event.createdAt + ':' + index} event={event} />
        )).reverse()}</ol>
      </div>
    </section>
  )
}
