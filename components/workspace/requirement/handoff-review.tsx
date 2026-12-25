'use client'

import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import type { ReactNode } from 'react'
import { ArrowRight, Check, CornerUpLeft } from 'lucide-react'
import { plan } from '@/lib/planning/actions'
import type { Handoff, Question } from '@/lib/planning/types'
import { displayDate } from '@/lib/workspace-data'
import { RequirementSaveError } from '@/components/editors/requirement-conflict'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import styles from './handoff.module.scss'
import { Field } from '@/components/ui/form-parts'
import { Textarea } from '@/components/ui/textarea'
import { useAsyncAction } from '../shared/use-async-action'
import { useAnswerDraft } from './use-answer-draft'
import { HandoffDiff } from './handoff-diff'
import { Sources } from '../discussion/sources'
import { HandoffResult, InvalidAnswer, QuestionContext } from './handoff-result'

function AnswerConflict({ latest, index, choose }: {
  latest: Question
  index: number
  choose: (mine: boolean) => void
}) {
  return (
    <div role="group" aria-label={t('第 {0} 题结论冲突', index)} className="space-y-2 rounded-2xl bg-default/50 p-3">
      <p className="font-medium">{t('最新结论')}
        <span className="ms-2 font-normal text-muted">{latest.answerActorName} {latest.answerActorId && '#' + latest.answerActorId}
          {latest.answerAt && ' · ' + displayDate(latest.answerAt, 'time')}</span>
      </p>
      <p className="whitespace-pre-wrap wrap-anywhere">{latest.answer || t('已清空')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="xs" variant="outline" aria-label={t('第 {0} 题保留我的输入', index)}
          onClick={() => choose(true)}>{t('保留我的输入')}</Button>
        <Button type="button" size="xs" variant="outline" aria-label={t('第 {0} 题采用最新结论', index)}
          onClick={() => choose(false)}>{t('采用最新结论')}</Button>
      </div>
    </div>
  )
}

export function HandoffQuestions({ questions, previous, onAnswer, onMark, conflicts, archived }: {
  archived?: boolean
  conflicts?: Map<string, Question>
  questions: Question[]
  previous?: Question[]
  onAnswer?: (id: string, answer: string, resolve?: boolean) => void
  onMark?: (id: string, selected: boolean) => void
}) {
  const prior = new Map(previous?.map(q => [q.id, q]))
  return (
    <ol className="divide-y divide-separator text-xs">
      {questions.map((q, i) => (
        <li tabIndex={-1} data-question={q.id} key={q.id} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
          <p className="text-sm font-medium">{i + 1}. {q.question}
            {q.required && <span className="ms-2 text-xs font-normal text-muted">{t('必答')}</span>}
          </p>
          <Sources item={q} />
          <QuestionContext item={q} before={prior.get(q.id)} />
          {q.needsRevision && !onMark && <span className="text-warning-soft-foreground">{t('需研发补充')}</span>}
          <InvalidAnswer item={q} />
          {q.answerAt && q.answer && (
            <p className="text-muted">
              {q.answerState === 'confirmed' ? t('已确认') : t('草稿')} · {q.answerActorName} #{q.answerActorId}
              <time className="ms-1.5" dateTime={q.answerAt}>{displayDate(q.answerAt, 'time')}</time>
            </p>
          )}
          {onMark && (
            <Checkbox isSelected={!!q.needsRevision} onChange={selected => onMark(q.id, selected)}>
              <Checkbox.Content className="gap-1.5">
                <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                <span className="text-xs">{t('补充问题')} {i + 1}</span>
              </Checkbox.Content>
            </Checkbox>
          )}
          {onAnswer ? (
            <>
              {conflicts?.has(q.id) && <p role="alert" className="mt-2 font-medium text-warning-soft-foreground">{t('本题有不同结论，请核对后选择')}</p>}
              <label className="block">
                {conflicts?.has(q.id) && <span className="text-muted">{t('我的输入')}</span>}
                <Textarea aria-label={t('产品结论 ') + (i + 1)} placeholder={t('填写产品结论')} rows={2}
                  value={q.answer} className="mt-1 w-full" onChange={e => onAnswer(q.id, e.target.value)} />
              </label>
              {conflicts?.has(q.id) && <AnswerConflict latest={conflicts.get(q.id)!} index={i + 1}
                choose={mine => onAnswer(q.id, mine ? q.answer : conflicts.get(q.id)!.answer, true)} />}
            </>
          ) : q.answer && <p className="whitespace-pre-wrap">{archived && q.answerState === 'draft' ? t('暂存答案') : t('产品结论')}　{q.answer}</p>}
        </li>
      ))}
    </ol>
  )
}

export function HandoffReview({ round, previous, signature, revision, canAnswer, canContinue, stale, onDirty, onSaved, heading, actions, notice }: {
  heading: ReactNode
  actions: ReactNode
  notice: ReactNode
  round: Handoff
  previous?: Handoff
  signature?: Handoff
  revision: number
  canAnswer: boolean
  canContinue: boolean
  stale: boolean
  onDirty: (dirty: boolean) => void
  onSaved: () => void
}) {
  const signed = round.status === 'confirmed' || round.status === 'continued' || round.resumeStatus === 'confirmed'
  const { busy, error, run, clearError } = useAsyncAction()
  const { dirty, detached, edited, questions, conflicts, change, mark, reason, setReason, reset } = useAnswerDraft(round, onDirty)
  const selected = questions.filter(q => q.needsRevision).length
  const remaining = questions.filter(q => q.required && !q.answer.trim()).length
  const changed = detached || !!conflicts.size
  const canConfirm = !remaining && !changed

  async function save(action: 'return' | 'draft' | 'confirm' | 'continue') {
    if (changed) return
    const ok = await run(() => plan({
      kind: 'handoff', action, expectedRound: round.revision, requirementId: round.requirementId, questions, reason: reason?.trim(),
    }, revision))
    if (ok) {
      reset()
      if (action !== 'draft') onSaved()
    }
  }

  return (
    <Card className={styles.card} data-signed={signed && !stale && round.status !== 'transfer'}>
      <CardHeader className={styles.heading}>
        {heading}
        {(actions || (canContinue && !detached)) && (
          <div className="flex flex-wrap gap-2">
            {actions}
            {canContinue && !detached && (
              <Button type="button" size="sm" isPending={busy} onClick={() => void save('continue')}>
                {t('继续研发')}<ArrowRight aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="min-w-0 gap-2.5">
        {notice}
        {!signed && !stale && previous && previous.snapshot !== round.snapshot && (
          <HandoffDiff round={previous} snapshot={round.snapshot} stale={false} />
        )}
        {!signed && !(round.questions.length===1 && round.questions[0].question===round.summary) && <p className="whitespace-pre-wrap text-sm">{round.summary}</p>}
        {round.reason && <p className="text-sm text-warning-soft-foreground">{round.action === 'return' ? t('退回原因') : t('转交说明')}　{round.reason}</p>}
        <fieldset disabled={busy} className="min-w-0 space-y-2.5">
          {detached && (
            <div className="space-y-2 rounded-2xl border border-warning p-3 text-xs">
              <p role="alert">{t('交接已更新，以下是上一轮尚未提交的输入，无法写入当前轮次。')}</p>
              <HandoffQuestions questions={questions.filter(q => edited.has(q.id))} />
              {reason && <p>{t('退回原因')}　{reason}</p>}
              <Button type="button" size="xs" variant="outline" onClick={reset}>{t('放弃旧稿，查看当前轮次')}</Button>
            </div>
          )}
          {dirty && !canAnswer && !detached && <p className="text-xs text-warning-soft-foreground">{t('以下是未提交的产品结论，供核对。')}</p>}
          {reason !== undefined && !detached && <p className="text-xs text-muted">{t('勾选需要补充的问题，未勾选时退回全部。')}</p>}
          {signed ? (
            <HandoffResult key={round.revision} round={round} previous={previous} signature={signature} stale={stale} />
          ) : <HandoffQuestions questions={detached ? round.questions : questions} previous={previous?.questions}
            conflicts={conflicts} onAnswer={canAnswer && !detached ? change : undefined}
            onMark={canAnswer && !detached && reason !== undefined ? mark : undefined} />}
          {conflicts.size > 0 && <p role="status" className="text-xs text-warning-soft-foreground">{t('还有')} {conflicts.size} {t('题需要核对，其他答案已保留。')}</p>}
          {canAnswer && !detached && reason === undefined && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <div role="status" className="me-auto flex basis-full flex-wrap gap-2 text-xs text-muted @min-[28rem]:basis-auto">
                {!dirty && round.action === 'draft' && <span>{t('结论已暂存')}</span>}
                {remaining > 0 && <span>{t('还有')} {remaining} {t('项必答')}</span>}
              </div>
              <Button type="button" size="sm" variant="ghost" disabled={!!changed}
                onClick={() => setReason('')}><CornerUpLeft />{t('退回补充')}</Button>
              <Button type="button" size="sm" variant="outline" disabled={!dirty || changed}
                onClick={() => void save('draft')}>{t('暂存结论')}</Button>
              <Button type="button" size="sm" disabled={!canConfirm} onClick={() => void save('confirm')}><Check />{t('最终确认')}</Button>
            </div>
          )}
          {canAnswer && !detached && reason !== undefined && (
            <div className="space-y-2">
              <Field id="handoff-reason" label={t('退回原因')}>
                <Textarea id="handoff-reason" autoFocus value={reason} placeholder={t('请说明研发还需要补充什么')} rows={2}
                  onChange={e => setReason(e.target.value)} />
              </Field>
              <div className="flex flex-wrap justify-end gap-2">
                <span role="status" className="me-auto self-center text-xs text-muted">
                  {selected ? t('仅退回勾选的 {0} 项', selected) : t('未勾选，将退回全部 {0} 项', questions.length)}
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setReason(undefined)}>{t('取消')}</Button>
                <Button type="button" size="sm" disabled={!reason.trim() || !!changed} onClick={() => void save('return')}>{t('确认退回')}</Button>
              </div>
            </div>
          )}
        </fieldset>
        <RequirementSaveError message={error} onRefresh={clearError} />
      </CardContent>
    </Card>
  )
}
