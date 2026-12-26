'use client'

import { t } from '@/lib/i18n'
import { Checkbox } from '@heroui/react/checkbox'
import { ArrowDown, ArrowUp, Plus, Send, X } from 'lucide-react'
import { useState } from 'react'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Requirement } from '@/lib/mygo'
import { plan } from '@/lib/planning/actions'
import type { Handoff, Question } from '@/lib/planning/types'
import { useWorkspace } from '@/lib/workspace-store'
import { HumanField } from '@/components/editors/requirement-people'
import { Button } from '@/components/ui/button'
import { RequirementSaveError } from '@/components/editors/requirement-conflict'
import { Field } from '@/components/ui/form-parts'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Sources, Clause } from '../discussion/sources'
import { QuestionDiff } from './handoff-diff'
import { useAsyncAction } from '../shared/use-async-action'

function emptyQuestion(): Question {
  return { id: crypto.randomUUID(), revision: 0, question: '', suggestion: '', impact: '', answer: '', required: true }
}

export function HandoffEditor({ requirement, round, priorRevision, transfer, cloud, me, onClose, readOnly }: {
  requirement: Requirement
  round?: Handoff
  priorRevision: number
  transfer: boolean
  cloud: boolean
  readOnly?: boolean
  me?: number
  onClose: () => void
}) {
  const actors = useTeamStore(s => s.actors)
  const teamId = useTeamStore(s => s.activeTeamId)
  const planning = useWorkspace(s => s.data?.planning)
  const [base, setBase] = useState({ revision: planning?.revision, priorRevision, round })
  const changed = base.priorRevision !== priorRevision || round?.createdAt !== base.round?.createdAt
  const priorQuestions = new Map(base.round?.questions.map(q => [q.id, q]))
  const [questions, setQuestions] = useState(() => round?.questions ?? [emptyQuestion()])
  const [summary, setSummary] = useState(round?.summary || requirement.implementation)
  const [reason, setReason] = useState('')
  const valid = (id?: number) => actors.find(a => a.teamId === teamId && a.enabled && a.kind === 'human' && (!cloud || a.userId) && a.id === id)?.id || 0
  const line = planning?.lines.find(l => l.id === requirement.businessLineId)
  const [engineerId, setEngineer] = useState(() => valid(round?.engineerId ?? (requirement.engineerId || requirement.assigneeActorId)))
  const [productActorId, setProduct] = useState(() => valid(round?.productActorId ?? requirement.productActorId))
  const { busy, error, run, clearError } = useAsyncAction()
  const missing = !valid(engineerId) || !valid(productActorId)
  const lockedRecipients = !!round && !transfer
  const designated = valid(requirement.engineerId || requirement.assigneeActorId)
  const unauthorized = !transfer && cloud && (engineerId !== me || (!!designated && designated !== me))
  const invalid = transfer
    ? !reason.trim() || (round?.engineerId === engineerId && round?.productActorId === productActorId)
    : !summary.trim() || questions.some(q => !q.question.trim())

  function update(id: string, fields: Partial<Question>) {
    setQuestions(items => items.map(q => id === q.id ? { ...q, ...fields } : q))
  }

  function move(id: string, direction: number) {
    setQuestions(items => {
      const next = items.slice()
      const index = next.findIndex(q => q.id === id)
      if (index < 0 || index + direction < 0 || index + direction >= next.length) return items
      next.splice(index + direction, 0, ...next.splice(index, 1))
      return next
    })
  }

  async function save() {
    if (readOnly || missing || invalid || unauthorized || changed || base.revision !== planning?.revision) return
    const ok = await run(() => plan({
      kind: 'handoff', requirementId: requirement.id, engineerId, productActorId, expectedRound: base.priorRevision,
      ...(transfer ? { action: 'transfer', reason } : { action: 'submit', summary, questions }),
    }, base.revision))
    if (ok) onClose()
  }

  return (
    <form aria-label={transfer ? t('转交确认') : t('提交拆分稿')} className="space-y-3" onSubmit={e => {
      e.preventDefault()
      void save()
    }}>
      <fieldset className="min-w-0 space-y-3" disabled={busy || readOnly}>
        <div className="grid gap-3 @min-[22rem]:grid-cols-2">
          <HumanField id="handoff-product" label={t('产品确认人')} value={productActorId} versionId={requirement.versionId}
            disabled={lockedRecipients} preferred={line?.ownerId} onChange={setProduct} claimed={cloud} />
          <HumanField id="handoff-engineer" label={t('研发接收人')} value={engineerId} versionId={requirement.versionId}
            disabled={lockedRecipients || (cloud && !!designated && !transfer)} preferred={requirement.assigneeActorId} onChange={setEngineer} claimed={cloud} />
        </div>
        {missing && <p className="text-xs text-muted">{t('请选择两位接收人。')}{cloud ? t('仅显示已认领的有效成员。') : t('Bot 无法接收人工确认。')}</p>}
        {!missing && unauthorized && <p className="text-xs text-muted">{t('请由指定的研发接收人提交。')}</p>}
        {transfer ? (
          <Field id="handoff-transfer" label={t('转交原因')}>
            <Input id="handoff-transfer" value={reason} onChange={e => setReason(e.target.value)} />
          </Field>
        ) : <>
          <Field id="handoff-summary" label={t('拆分摘要')}>
            <Textarea id="handoff-summary" rows={2} value={summary} onChange={e => setSummary(e.target.value)}
              placeholder={t('简述拆分结果和需要产品决策的部分')} />
          </Field>
          {questions.map((q, i) => (
            <div key={q.id} className="min-w-0 space-y-2 border-t border-separator pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="me-auto text-xs font-medium" htmlFor={'handoff-question-' + i}>{t('问题')} {i + 1}</label>
                {q.needsRevision && <span className="text-xs text-warning-soft-foreground">{t('需补充')}</span>}
                <Checkbox aria-label={t('问题 ') + (i + 1) + t(' 必答')} isSelected={q.required} onChange={required => update(q.id, { required })} className="gap-1 text-xs">
                  <Checkbox.Content className="gap-1.5">
                    <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>{t('必答')}
                  </Checkbox.Content>
                </Checkbox>
                {i > 0 && <Button type="button" size="icon-xs" variant="ghost" aria-label={t('上移问题 ') + (i + 1)}
                  onClick={() => move(q.id, -1)}><ArrowUp /></Button>}
                {i < questions.length - 1 && <Button type="button" size="icon-xs" variant="ghost" aria-label={t('下移问题 ') + (i + 1)}
                  onClick={() => move(q.id, 1)}><ArrowDown /></Button>}
                {questions.length > 1 && (
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={t('移除问题 ') + (i + 1)}
                    onClick={() => setQuestions(items => items.filter(item => item.id !== q.id))}><X /></Button>
                )}
              </div>
              <Input id={'handoff-question-' + i} value={q.question} placeholder={t('需要产品决定什么？')}
                className="w-full" onChange={e => update(q.id, { question: e.target.value })} />
              <div className="grid gap-2 @min-[22rem]:grid-cols-2">
                <Input aria-label={t('研发建议 ') + (i + 1)} value={q.suggestion} placeholder={t('研发建议')}
                  onChange={e => update(q.id, { suggestion: e.target.value })} />
                <Input aria-label={t('影响范围 ') + (i + 1)} value={q.impact} placeholder={t('影响范围')}
                  onChange={e => update(q.id, { impact: e.target.value })} />
              </div>
              {q.answer && <p className="text-xs text-muted">{q.answerState === 'confirmed' ? t('已确认') : t('暂存结论')}　{q.answer}</p>}
              <Sources item={q} />
              {q.sources && <Clause text={requirement.acceptance} value={q.clause} onChange={clause=>update(q.id,{clause})} />}
              <QuestionDiff before={priorQuestions.get(q.id)} after={q} />
            </div>
          ))}
          <Button type="button" variant="outline" size="xs" onClick={() => setQuestions(items => [...items, emptyQuestion()])}>
            <Plus />{t('添加问题')}
          </Button>
        </>}
      </fieldset>
      {changed && <p role="alert" className="text-xs text-warning-soft-foreground">{t('交接记录已更新，请核对新记录后重新打开表单。')}</p>}
      {!changed && base.revision !== planning?.revision && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {t('工作区已更新，请核对拆分和验收条件。')}
          <Button size="xs" type="button" variant="outline" onClick={() => setBase({ ...base, revision: planning?.revision })}>
            {t('已核对，保留草稿')}
          </Button>
        </div>
      )}
      <RequirementSaveError message={error} onRefresh={clearError} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>{t('取消')}</Button>
        <Button type="submit" size="sm" disabled={busy || readOnly || invalid || missing || unauthorized || changed || base.revision !== planning?.revision} isPending={busy}>
          <Send />{transfer ? t('确认转交') : t('提交确认请求')}
        </Button>
      </div>
    </form>
  )
}
