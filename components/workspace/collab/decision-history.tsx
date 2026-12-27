'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { decisionsIn } from '@/lib/collab/decision-history'
import { reviseDecision } from '@/lib/collab/store'
import type { CollabMessage } from '@/lib/collab/types'
import type { Question } from '@/lib/collab/questions'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { actorName, useSession } from './context'

export function PriorAnswer({ row }: { row: Question }) {
  const view = useSession()
  const prior = row.prior!
  const reply = view.session.messages.find(m => m.id === prior.answerId)
  const answer = reply?.answers?.find(a => a.id === prior.questionId)
  if (!reply || !answer) return null
  return <div className="rounded-lg bg-warning-soft p-2 text-sm">
    <strong>{t('请重新确认') + ' · ' + actorName(view, reply.actorId)}</strong>
    <p className="whitespace-pre-wrap">{t('历史答复')} · {answer.answer}</p>
    <p>{t('请明确保留原答复或填写新答复。')}</p>
  </div>
}

export function DecisionHistory({ card, row }: { card: CollabMessage, row: Question }) {
  const { session, myActorId, readOnly, busy } = useSession()
  const [draft, setDraft] = useState<string>()
  const [error, setError] = useState('')
  const current = decisionsIn(session).find(item => item.card === card && item.question.id === row.id)
  if (!current) return <small className="text-muted">{t('已失效')}</small>
  if (current.reply.actorId !== myActorId || readOnly || session.status === 'completed' ||
      session.gate?.verification || session.gate?.contract || (session.gate && session.gate.ownerActorId !== myActorId) ||
      session.messages.some(m => m.id === session.gate?.id && m.questions)) return null
  const submit = async () => {
    if (!draft?.trim() || busy) return
    setError('')
    try {
      await reviseDecision(session.id, current.reply.id, row.id, draft)
      setDraft(undefined)
    } catch (err) { setError(displayError(readableError(err))) }
  }
  if (draft === undefined) return <Button size="xs" variant="ghost" disabled={busy}
    onClick={() => setDraft(current.answer)}>{t('修改答复')}</Button>
  return <div className="grid gap-2">
    <Textarea aria-label={t('修改答复')} value={draft} maxLength={8000} readOnly={busy}
      onChange={e => setDraft(e.target.value)} />
    <p className="text-xs text-muted">{t('确认后会重新核对相关节点和下游产物。')}</p>
    <div className="flex flex-wrap gap-2">
      <Button size="xs" disabled={busy || !draft.trim() || draft.trim() === current.answer}
        onClick={submit}>{t('确认修改')}</Button>
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => setDraft(undefined)}>{t('取消')}</Button>
    </div>
    {error && <p className="text-danger" role="alert">{error}</p>}
  </div>
}
