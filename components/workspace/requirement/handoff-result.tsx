'use client'

import { t } from '@/lib/i18n'
import { ChevronRight, ListTree } from 'lucide-react'
import { useId, useState } from 'react'
import type { Handoff, Question } from '@/lib/planning/types'
import { displayDate } from '@/lib/workspace-data'
import { Sources } from '../discussion/sources'
import styles from './handoff.module.scss'
import { HandoffDiff, QuestionDiff } from './handoff-diff'

export function InvalidAnswer({ item, archived = false }: { item: Question, archived?: boolean }) {
  const source = item.previousSource
  if (!item.previousAnswer) return null
  return (
    <p className={archived ? 'text-muted' : 'text-warning-soft-foreground'}>{t('旧结论已失效')}　{item.previousAnswer}
      {source && <span className="ms-1 text-muted">
        {t('· 问题第 {0} 版 ·', source.revision)} {source.state === 'confirmed' ? t('已确认') : t('暂存')}
        · {source.actorName} #{source.actorId}
      </span>}
    </p>
  )
}

function DetailField({ label, value }: { label: string, value: string }) {
  return (
    <p className={styles.field}>
      <span>{label}</span>
      <span>{value.split(/(?<=[，、；。])/u).map((clause, index) => (
        <span key={index}>{clause}</span>
      ))}</span>
    </p>
  )
}

export function QuestionContext({ item, before }: { item: Question, before?: Question }) {
  return (
    <>
      {item.suggestion && (!before || before.suggestion === item.suggestion) && <DetailField label={t('研发建议')} value={item.suggestion} />}
      {item.impact && (!before || before.impact === item.impact) && <DetailField label={t('影响范围')} value={item.impact} />}
      <QuestionDiff before={before} after={item} />
    </>
  )
}

export function SplitDetails({ round, previous, confirmed }: {
  round: Handoff
  previous?: Handoff
  confirmed?: number
}) {
  const [expanded, setExpanded] = useState(false)
  const [diff, setDiff] = useState(false)
  const details = useId()
  const before = new Map(previous?.questions.map(q => [q.id, q]))
  return (
    <div>
      <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={details}
        onClick={() => setExpanded(!expanded)}>
        <ListTree aria-hidden="true" className="size-4 shrink-0" />
        {t('拆分详情')}
        <span className="text-xs font-normal text-muted">
          {confirmed === undefined ? t('{0} 个问题', round.questions.length) : confirmed + t(' 项已确认')}
        </span>
        <ChevronRight aria-hidden="true" className="ms-auto size-4 shrink-0" />
      </button>
      <div hidden={!expanded} id={details} className={styles.breakdown}>
        <p className="whitespace-pre-wrap">{round.summary}</p>
        {round.questions.map(item => (
          <div key={item.id} className="mt-2 space-y-1 border-t border-separator pt-2">
            <p className="font-medium whitespace-pre-wrap">{item.question}</p>
            <QuestionContext item={item} />
          </div>
        ))}
      </div>
      {previous && <>
        <button type="button" className={styles.change} aria-expanded={diff} onClick={() => setDiff(!diff)}>
          {diff ? t('收起变更') : t('查看变更')}
        </button>
        <div hidden={!diff} className={styles.breakdown}>
          {previous.snapshot !== round.snapshot && <HandoffDiff round={previous} snapshot={round.snapshot} stale={false} />}
          {round.questions.map(item => (
            <div key={item.id} className="space-y-1 empty:hidden">
              <QuestionDiff before={before.get(item.id)} after={item} />
              <InvalidAnswer item={item} archived />
            </div>
          ))}
        </div>
      </>}
    </div>
  )
}

export function HandoffResult({ round, previous, signature, stale }: {
  round: Handoff
  previous?: Handoff
  signature?: Handoff
  stale: boolean
}) {
  const historical = stale && round.status === 'continued'
  const confirmed = round.questions.filter(q => q.answerState === 'confirmed' && q.answer).length
  return (
    <div className="text-[13px]">
      {stale && !historical && <p className="text-xs text-muted">{t('变更前的结论，仅供核对')}</p>}
      <ol aria-label={historical ? t('历史签署结论') : stale ? t('上一稿结论') : t('产品确认结论')} className="divide-y divide-separator">
        {round.questions.map((item, i) => (
          <li data-question={item.id} tabIndex={-1} key={item.id} className="py-2">
            <div className="min-w-0 space-y-1">
              <p className="whitespace-pre-wrap text-muted">{i + 1}. {item.question}
                <span className="ms-1 text-xs">{item.required ? t('必答') : t('选答')}</span>
              </p>
              <p className="leading-relaxed font-semibold whitespace-pre-wrap">{item.answer || t('选答项，未填写')}</p>
              {item.sources && <p className="text-xs text-muted">{t('适用范围')}　{item.impact}</p>}
              <Sources item={item} />
              {item.answerAt && item.answer && (item.answerActorId !== signature?.actorId || item.answerAt !== signature?.createdAt) && (
                <p className="text-xs text-muted">{item.answerActorName} #{item.answerActorId} ·
                  <time className="ms-1" dateTime={item.answerAt}>{displayDate(item.answerAt, 'time')}</time>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      <SplitDetails round={round} previous={previous} confirmed={confirmed} />
    </div>
  )
}
