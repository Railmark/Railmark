import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { reviewRecords, type ReviewAction } from '@/lib/collab/node-output'
import { stageInput } from '@/lib/collab/flow-inputs'
import { decisionsIn } from '@/lib/collab/decision-history'
import { reviewMutation } from '@/lib/collab/store'
import type { CollabMessage } from '@/lib/collab/types'
import { t, displayError } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { actorName, date, time, useSession } from './context'
import styles from './inspector.module.scss'
import { DeliveryRecords } from './delivery-records'

type Review = ReturnType<typeof reviewRecords>[number]

export function NodeRecords({ search }: { search: string }) {
  const { session } = useSession()
  const reviews = useMemo(() => reviewRecords(session), [session])
  const outputs = session.messages.filter(message => message.nodeOutput || (message.delivery && !message.delivery.repairOf))
  const visible = outputs.filter(message => {
    const output = message.nodeOutput
    if (!search || JSON.stringify(message.delivery)?.toLowerCase().includes(search)) return true
    if (!output) return message.text.toLowerCase().includes(search)
    const values = [output.name, output.body, ...output.findings.flatMap(item => [item.quote, item.text]),
      ...(output.rechecks ?? []).flatMap(item => [item.quote, item.status, item.evidence]),
      ...output.decisions.map(item => item.clause), ...reviews.filter(r => r.source.id === message.id)
        .flatMap(r => [statusLabel(r.status), ...r.history.map(item => item.text)])]
    return values.some(value => value.toLowerCase().includes(search))
  })
  if (!visible.length) return <p className="p-5 text-center text-xs text-muted">{t('未找到匹配的记录')}</p>
  return visible.toReversed().map(message => <Output key={message.id} message={message}
    reviews={reviews.filter(item => item.source.id === message.id)} />)
}

function Jump({ messageId, label }: { messageId: string, label: string }) {
  const view = useSession()
  return <Button size="xs" variant="ghost" className="max-w-full justify-start" onClick={() => {
    view.setDrawer(undefined)
    view.select(view.session.id, undefined, messageId)
  }}><span className="truncate">{label}</span></Button>
}

function Output({ message, reviews }: { message: CollabMessage, reviews: Review[] }) {
  const view = useSession()
  const output = message.nodeOutput
  const when = new Date(message.createdAt)
  return <section className={styles.event}>
    <strong>{output?.name ?? view.session.stages[message.stageIndex!]?.title}</strong>
    <time>{actorName(view, message.actorId)} · {date(when)} {time(when)}</time>
    <p className="whitespace-pre-wrap wrap-anywhere">{output?.body ?? message.text}</p>
    <DeliveryRecords message={message} />
    <Jump messageId={message.id} label={t('查看原消息')} />
    {output?.inputs.map(id => {
      const input = view.session.messages.find(item => item.id === id)
      const stage = input && view.session.stages[input.stageIndex!]
      return <Jump key={id} messageId={id} label={t('上游产物') + ' · ' + (input?.nodeOutput?.name ?? stage?.title ?? id)} />
    })}
    {output?.decisions.map(item => {
      const card = view.session.messages.find(row => row.id === item.cardId)
      const question = card?.questions?.find(row => row.id === item.questionId)
      const reply = view.session.messages.slice(0, view.session.messages.indexOf(message))
        .findLast(row => row.answerTo === item.cardId && row.answers?.some(a => a.id === item.questionId))
      const valid = decisionsIn(view.session).some(d => d.reply === reply && d.question.id === item.questionId)
      const answer = reply?.answers?.find(a => a.id === item.questionId)
      return <div className="grid gap-1" key={item.cardId + ':' + item.questionId}>
        <Jump messageId={item.cardId} label={t('澄清问题') + ' · ' + item.questionId} />
        <p>{question?.question}</p>
        {reply && <Jump messageId={reply.id} label={t('答复') + ' · ' + actorName(view, reply.actorId)} />}
        <p>{answer?.answer}{!valid && ' · ' + t('已失效')}</p>
        <p className="whitespace-pre-wrap">{t('落实条款')} · {item.clause}</p>
        {item.acceptance && <p>{t('验收标准')} · {item.acceptance}</p>}
      </div>
    })}
    {output?.rechecks?.map(check => <div key={check.findingId} className="border-t border-default pt-2">
      <strong>{t('逐项复核')} · {check.status === 'resolved' ? t('复核已解决')
        : check.status === 'recurred' ? t('问题复发') : t('待处理')}</strong>
      <Jump messageId={check.inputId} label={t('查看引用原文')} />
      <blockquote>{check.quote}</blockquote>
      <p>{check.evidence}</p>
    </div>)}
    {reviews.map(record => <FindingRecord key={record.finding.id} record={record} />)}
  </section>
}

function statusLabel(status: Review['status']) {
  return status === 'open' ? t('待处理') : status === 'close' ? t('已解决') : t('已撤回')
}

function FindingRecord({ record }: { record: Review }) {
  const view = useSession()
  const { session, myActorId } = view
  const { finding, status, history, stage } = record
  const original = session.messages.find(m => m.id === finding.inputId)
  const input = useMemo(() => {
    if (original?.stageIndex == null) return
    try { return stageInput(session, original.stageIndex) } catch { return }
  }, [session, original])
  const [quote, setQuote] = useState(finding.quote)
  const [evidence, setEvidence] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const permitted = session.creatorActorId === myActorId || stage?.approverId === myActorId
  const disabled = pending || view.busy || view.readOnly || session.status === 'completed'

  async function change(action: ReviewAction['action']) {
    if (disabled || !evidence.trim()) return
    setPending(true)
    setError('')
    try {
      const basis = action === 'close' && input?.messageId
        ? { inputId: input.messageId, documentId: input.documentId, quote: quote.trim() } : undefined
      await reviewMutation(session.id, { id: finding.id, action, evidence: evidence.trim(), basis })
      setEvidence('')
    } catch (e) { setError(displayError(readableError(e))) }
    finally { setPending(false) }
  }

  return <div className="grid gap-2 border-t border-default pt-2">
    <strong>{t('评审意见')} · {statusLabel(status)}</strong>
    <blockquote className="border-s-2 border-default ps-2 text-muted whitespace-pre-wrap">{finding.quote}</blockquote>
    <Jump messageId={finding.inputId} label={t('查看引用原文')} />
    <p className="whitespace-pre-wrap">{finding.text}</p>
    {status === 'open' && record.checks.at(-1)?.nodeOutput?.rechecks?.some(
      c => c.findingId === finding.id && c.status === 'resolved') && <p>{t('复核已解决，待人工确认关闭')}</p>}
    {history.map(item => {
      const action = item.reviewAction!
      const when = new Date(item.createdAt)
      return <div key={item.id}>
        <time>{actorName(view, item.actorId)} · {date(when)} {time(when)} · {action.action === 'reopen'
          ? t('已重开') : statusLabel(action.action)}</time>
        {action.basis && <>
          <Jump messageId={action.basis.inputId} label={t('解决依据原文')} />
          <p>{action.basis.quote}</p>
        </>}
        <p className="whitespace-pre-wrap">{action.evidence}</p>
        <Jump messageId={item.id} label={t('查看原消息')} />
      </div>
    })}
    {permitted && session.status !== 'completed' && <>
      {status === 'open' && input && <>
        <Jump messageId={input.messageId!} label={t('当前版本') + ' · ' + input.title} />
        <Textarea rows={2} aria-label={t('解决依据原文')} placeholder={t('引用当前版本中的原文')}
          value={quote} maxLength={1200} readOnly={disabled} onChange={event => setQuote(event.target.value)} />
      </>}
      <Textarea rows={2} aria-label={t('处理依据')} placeholder={t('填写处理依据或验证证据')}
        value={evidence} maxLength={2000} readOnly={disabled} onChange={event => setEvidence(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        {status === 'open' ? <>
          <Button size="xs" disabled={disabled || !evidence.trim() || !input || !quote.trim()} onClick={() => change('close')}>{t('标记已解决')}</Button>
          <Button size="xs" variant="secondary" disabled={disabled || !evidence.trim()}
            onClick={() => change('withdraw')}>{t('撤回意见')}</Button>
        </> : <Button size="xs" disabled={disabled || !evidence.trim()} onClick={() => change('reopen')}>{t('重开意见')}</Button>}
      </div>
    </>}
    {error && <p role="alert" className="text-xs text-danger">{error}</p>}
  </div>
}
