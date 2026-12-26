'use client'

import { t } from '@/lib/i18n'
import { Check, CircleDashed, Clock3, CodeXml, History, Undo2, X } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { Handoff } from '@/lib/planning/types'
import { displayDate } from '@/lib/workspace-data'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { HandoffContext, handoffActions, handoffActor } from './handoff-history'
import { HandoffQuestions } from './handoff-review'
import styles from './handoff.module.scss'

const states = {
  product: ['待确认', Clock3], returned: ['已退回', Undo2], transfer: ['待转交', CircleDashed],
  confirmed: ['已确认', Check], continued: ['已确认', Check], canceled: ['已取消', X],
} as const

// Drafts, transfers and the final sign-off are events within the same submission.
export function handoffRounds(history: Handoff[]) {
  const rounds = new Map<number, Handoff>()
  for (const event of history) rounds.set(event.revision, event)
  return [...rounds.values()]
}

export function HandoffTimeline({ rounds, selected, stale, engineer, onSelect }: {
  rounds: Handoff[]
  selected: number
  stale: boolean
  engineer: string
  onSelect: (revision: number) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const latest = rounds.at(-1)!
  const received = latest.status === 'continued'
  useLayoutEffect(() => {
    const node = track.current
    const step = node?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!node || !step) return
    // Scroll only the timeline, never jump away from a draft in the main pane.
    const reveal = () => {
      const left = step.getBoundingClientRect().left - node.getBoundingClientRect().left
      if (selected === latest.revision) node.scrollLeft = node.scrollWidth
      else if (left < 0 || left + step.offsetWidth > node.clientWidth) {
        node.scrollLeft += left - (node.clientWidth - step.offsetWidth) / 2
      }
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(node)
    reveal()
    return () => observer.disconnect()
  }, [selected, latest.revision])
  return (
    <ScrollArea horizontal scrollbarSize="thin" viewportProps={{ ref: track, size: 0, className: styles.timelineViewport }}>
      <ol className={styles.timeline} aria-label={t('交接时间线')}>
        {rounds.map(round => {
          const outdated = stale && round === latest && latest.status !== 'transfer'
          const [labelKey, Icon] = outdated && received ? ['历史结论', History] as const
            : outdated ? ['待重提', Clock3] as const : states[round.status]
          const label = t(labelKey)
          const valid = !outdated && (round.status === 'confirmed' || round.status === 'continued')
          const time = displayDate(round.createdAt, 'time')
          return (
            <li key={round.revision} data-selected={selected === round.revision} data-signed={valid}>
              <button type="button" aria-label={t('查看第 {0} 版', round.revision)}
                aria-pressed={selected === round.revision} aria-current={round === latest ? 'step' : undefined}
                aria-description={time + ' ' + label} onClick={() => onSelect(round.revision)}>
                <span className={styles.node}><Icon aria-hidden="true" className="size-4" /></span>
                <strong>{t('第 {0} 版', round.revision)}</strong>
                <small><time dateTime={round.createdAt}>{time.slice(-5)} · </time>{label}</small>
              </button>
            </li>
          )
        })}
        {latest.status !== 'canceled' && <li data-signed={received && !stale}>
          <div>
            <span className={styles.node}>{received ? <Check className="size-4" /> : <CodeXml className="size-4" />}</span>
            <strong>{t('研发接收')}</strong>
            <small title={engineer}>{received ? t('已继续') : engineer}</small>
          </div>
        </li>}
      </ol>
    </ScrollArea>
  )
}

export function HandoffSnapshot({ round, latest, onReturn }: {
  round: Handoff
  latest: number
  onReturn: () => void
}) {
  return (
    <Card role="region" aria-label={t('第 {0} 版交接快照', round.revision)} className={styles.card}>
      <CardHeader className={styles.heading}>
        <div>
          <CardTitle className="flex items-center gap-2">
            <History aria-hidden="true" className="size-4" />
            {t('第 {0} 版 ·', round.revision)} {states[round.status][0]}<span className="text-xs font-normal text-muted">{t('历史只读')}</span>
          </CardTitle>
          <p className="mt-1 text-xs text-muted">
            {handoffActor(round)} {t('于')} {displayDate(round.createdAt, 'time')} {handoffActions[round.action] ?? t('更新记录')}
          </p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={onReturn}>{t('回到第 {0} 版', latest)}</Button>
      </CardHeader>
      <CardContent className="gap-3">
        <HandoffContext event={round} />
        <HandoffQuestions archived questions={round.questions} />
      </CardContent>
    </Card>
  )
}
