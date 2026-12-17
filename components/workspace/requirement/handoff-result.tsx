'use client'

import { ChevronDown, CircleCheck } from 'lucide-react'
import { useId, useState } from 'react'
import type { Handoff, Question } from '../../../lib/planning/types'
import { displayDate } from '../../../lib/workspace-data'
import { Button } from '../../ui/button'
import { HandoffDiff, QuestionDiff } from './handoff-diff'

export function InvalidAnswer({ item, archived = false }: { item: Question, archived?: boolean }) {
  const source = item.previousSource
  if (!item.previousAnswer) return null
  return (
    <p className={archived ? 'text-muted' : 'text-warning-soft-foreground'}>旧结论已失效　{item.previousAnswer}
      {source && <span className="ms-1 text-muted">
        · 问题第 {source.revision} 版 · {source.state === 'confirmed' ? '已确认' : '暂存'}
        · {source.actorName} #{source.actorId}
      </span>}
    </p>
  )
}

import { Sources } from '../discussion/sources'

export function QuestionContext({ item, before }: { item: Question, before?: Question }) {
  return (
    <>
      {item.suggestion && (!before || before.suggestion === item.suggestion) && <p className="text-muted">研发建议　{item.suggestion}</p>}
      {item.impact && (!before || before.impact === item.impact) && <p className="text-muted">影响范围　{item.impact}</p>}
      <QuestionDiff before={before} after={item} />
    </>
  )
}

export function HandoffResult({ round, previous, signature, stale }: {
  round: Handoff
  previous?: Handoff
  signature?: Handoff
  stale: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const details = useId()
  const historical = stale && round.status === 'continued'
  const confirmed = round.questions.filter(q => q.answerState === 'confirmed' && q.answer).length
  const before = new Map(previous?.questions.map(q => [q.id, q]))
  return (
    <div className="space-y-2 text-sm">
      {stale && !historical && <p className="text-xs text-muted">变更前的结论，仅供核对</p>}
      <ol aria-label={historical ? '历史签署结论' : stale ? '上一稿结论' : '产品确认结论'} className="space-y-4">
        {round.questions.map((item, i) => (
          <li data-question={item.id} tabIndex={-1} key={item.id} className="flex items-start gap-2.5">
            {stale ? <span className="text-muted">{i + 1}.</span>
              : <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />}
            <div className="min-w-0 space-y-1">
              <p className="text-muted">{item.question}</p>
              <p className="text-sm leading-relaxed font-medium whitespace-pre-wrap @min-[28rem]:text-[0.9375rem]">{item.answer || '选答项，未填写'}</p>
              {item.sources && <p className="text-xs text-muted">适用范围　{item.impact}</p>}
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
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2 text-xs text-muted">
        <Button type="button" size="xs" variant="ghost" aria-expanded={expanded} aria-controls={details}
          onClick={() => setExpanded(!expanded)}>
          <ChevronDown aria-hidden="true" className={expanded ? 'rotate-180' : ''} />
          {previous ? expanded ? '收起变更' : '查看变更' : expanded ? '收起拆分详情' : '查看拆分详情'}
        </Button>
        <span>第 {round.revision} 版 · {historical ? '历史记录' : stale ? '已失效' : confirmed + ' 项已确认'}</span>
      </div>
      <div hidden={!expanded} id={details} className="space-y-3 rounded-lg bg-default/40 p-3 text-xs">
        <p className="whitespace-pre-wrap">{round.summary}</p>
        {previous && previous.snapshot !== round.snapshot && (
          <HandoffDiff round={previous} snapshot={round.snapshot} stale={false} />
        )}
        {round.questions.map(item => (
          <div key={item.id} className="space-y-1">
            <p className="font-medium">{item.question}</p>
            <QuestionContext item={item} before={before.get(item.id)} />
            <InvalidAnswer item={item} archived />
          </div>
        ))}
      </div>
    </div>
  )
}
