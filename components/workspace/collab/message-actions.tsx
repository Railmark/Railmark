import { useState } from 'react'
import { ArrowRight, ClipboardCheck, FileText, Lock, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Chip } from '@heroui/react/chip'
import type { CollabDoc, CollabMessage } from '@/lib/collab/types'
import { displayError, t } from '@/lib/i18n'
import { needsRetest } from '@/lib/collab/documents'
import { returnPath } from '@/lib/collab/flow-inputs'
import { actorName, latestDoc, useSession } from './context'
import { QuestionSheet } from './question-sheet'
import { decisionState } from './decision-state'
import { ConfirmRequest, InterventionActions } from './interventions'
import { VerificationDecision } from './verification-decision'
import { decisionDraftKey, submitDecision, useDecisionDraft, useDraft } from './drafts'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import { pendingInstructions } from '@/lib/collab/turn-queue'
import { pendingAdvice } from '@/lib/collab/bot-advice'
import { canTransfer, isHumanOutputGate } from '@/lib/collab/relay'
import { canReceiveTransfer } from '@/lib/collab/participants'
import { OptionSelect } from '@/components/ui/option-select'
import styles from './conversation.module.scss'

export function DocumentCard({ doc }: { doc: CollabDoc }) {
  const view = useSession()
  const latest = latestDoc(view.session, doc.kind)
  const [open, setOpen] = useState(false)
  const stale = latest.id !== doc.id
  const Icon = { requirement: FileText, plan: Workflow, report: ClipboardCheck }[doc.kind]
  const card = <Button variant="ghost" data-stale={stale} className={styles.card}
    onClick={stale ? undefined : () => view.openDoc(doc)}>
    <span className={styles.docIcon}><Icon size={18} /></span>
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <strong className="wrap-anywhere">{doc.title} v{doc.version}</strong>
        <Chip size="sm" color={stale ? 'default' : 'accent'} variant="soft">
          <Chip.Label className="text-[11px]">{stale ? t('已在下方更新') : t('最新版')}</Chip.Label>
        </Chip>
      </span>
      <span className="mt-0.5 block text-xs text-muted">{doc.summary}</span>
    </span>
    <ArrowRight size={15} />
  </Button>
  if (!stale) return card
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger>{card}</PopoverTrigger>
    <PopoverContent align="start">
      <PopoverTitle className="sr-only">{t('查看差异')}</PopoverTitle>
      <p className="mb-2 text-sm">{t('文档已更新至 v{0}', latest.version)}</p>
      <div className="flex gap-2">
        <Button size="xs" variant="secondary" onClick={() => { setOpen(false); view.openDoc(latest) }}>{t('打开最新版')}</Button>
        <Button size="xs" onClick={() => { setOpen(false); view.openDoc(latest, doc) }}>{t('查看差异')}</Button>
      </div>
    </PopoverContent>
  </Popover>
}

export function Decision({ message }: { message?: CollabMessage }) {
  const view = useSession()
  const gate = view.session.gate
  const scope = useTeamStore(scopeKey)
  const [override, setOverride] = useState(false)
  const [reason, setReason] = useDraft('railmark.collab.override.' + view.myActorId + '.' + gate?.id)
  if (!gate) return null
  const draftKey = decisionDraftKey(scope, view.myActorId, view.session)
  const advice = pendingAdvice(view.session)
  const { responsible, disabled, staleQuestions } = decisionState(view, message)
  const stale = view.staleReport ?? needsRetest(view.session)
  const redteam = gate.kind === 'redteam'

  return <section className={styles.decision} aria-label={t('待确认')}>
    <strong>{responsible ? (message?.questions ? t('请你回答') : gate.verification ? t('独立验证') :
      gate.approval ? t('请你审批') : t('待我确认'))
      : t('待 {0} 确认', actorName(view, gate.ownerActorId))}</strong>
    {pendingInstructions(view.session) ? <>
      <p className="text-xs text-muted">{t('原节点完成后暂停，确认后按补充内容重跑，可能产生额外用量。')}</p>
      <Button size="sm" disabled={disabled} onClick={() => view.send('', 'retry').catch(() => {})}>
        {t('按补充内容重跑')}
      </Button>
    </> : advice ? <>
      <p>{actorName(view, advice.actorId)} · {advice.request.text}</p>
      {view.actors.some(a => a.id === advice.actorId && a.kind === 'bot') ?
        <Button size="sm" disabled={disabled} onClick={() => view.send('', 'retry').catch(() => {})}>
          {t('咨询失败，重新发送')}
        </Button> : <p>{t('请在下方回复咨询')}</p>}
    </> : message?.intervention?.kind === 'request' ? <ConfirmRequest key={message.id} message={message} /> : <>
    <InterventionActions key={gate.id + '-' + gate.ownerActorId} />
    {gate.reason !== message?.text && <p>{gate.reason}</p>}
    {gate.approval && <Approval key={draftKey} draftKey={draftKey} disabled={disabled} />}
    {responsible && isHumanOutputGate(view.session, view.actors) && <p className="text-xs text-muted">
      {t('在流程中发送节点结论即可提交。普通讨论请使用群讨论。')}
    </p>}
    {canTransfer(view.session, view.myActorId, view.actors) && <Transfer key={draftKey} draftKey={draftKey} disabled={disabled} />}
    {staleQuestions ? (responsible && !view.readOnly
      ? <Button size="sm" disabled={view.busy}
        onClick={() => view.send(gate.id, 'refreshQuestions').catch(() => {})}>{t('需求已更新，重新澄清')}</Button>
      : <p className="text-sm text-muted">{t('需求已更新，重新澄清')}</p>)
      : message?.questions && <QuestionSheet message={message} disabled={disabled} readOnly={!responsible || !!view.readOnly} />}
    {gate.verification && <VerificationDecision key={gate.id} disabled={disabled} stale={stale} />}
    {gate.contract && <ContractApproval key={gate.id} disabled={disabled} text={message?.options?.[0] ?? ''} />}
    {!gate.contract && message?.options?.map((option, i) => <Button key={i} size="sm" variant="outline" className={styles.option}
      disabled={disabled} onClick={() => view.send(option).catch(() => {})}>
      {i === 0 && <Chip size="sm" variant="soft" color="accent">{t('推荐')}</Chip>}{option}
    </Button>)}
    {gate.kind === 'acceptance' && stale && <>
      <p className="text-xs text-warning">{t('验收依据已变化，请重新测试')}</p>
      <Button size="sm" disabled={disabled} onClick={() => view.send(t('按最新版本重新测试'), 'retest').catch(() => {})}>
        {t('按最新版本重新测试')}
      </Button>
    </>}
    {gate.kind === 'acceptance' && !stale && <Button size="sm" disabled={disabled}
      onClick={() => view.send(t('验收通过'), 'accept').catch(() => {})}>{t('验收通过')}</Button>}
    {redteam && <div className="flex flex-wrap gap-2">
      <Button size="xs" variant="secondary" disabled><Lock />{t('进入编码阶段')}</Button>
      {view.canOverride && !staleQuestions && <Button size="xs" variant="outline" disabled={view.busy || view.readOnly}
        onClick={() => setOverride(!override)} aria-expanded={override}>{t('人工裁定放行')}</Button>}
    </div>}
    {override && <div className="grid gap-2">
      <Textarea rows={2} value={reason} onChange={event => setReason(event.target.value)}
        placeholder={t('填写放行理由')} aria-label={t('填写放行理由')} />
      <Button size="sm" disabled={!reason.trim() || view.busy || view.readOnly}
        onClick={async () => {
          try { await view.send(reason.trim(), 'override') } catch { return }
          setReason('')
          setOverride(false)
        }}>{t('确认放行')}</Button>
    </div>}
    </>}
  </section>
}

function Approval({ disabled, draftKey }: { disabled: boolean, draftKey: string }) {
  const { session, send } = useSession()
  const reason = useDecisionDraft(draftKey + '.reject')
  const [restored, setRestored] = useState(!!reason.value)
  const stage = session.stages[session.stageIndex]
  const path = returnPath(session, () => -1)
  const target = session.stages[path.index]
  return <>
    {target && <div className="flex flex-wrap justify-between gap-1 text-xs">
      <strong>{t('退回理由')}</strong>
      {restored && reason.value && <span className="text-muted">{t('已恢复本机草稿')}</span>}
    </div>}
    {path.error && <p className="text-xs text-muted">{displayError(path.error)}</p>}
    {target && <Textarea rows={3} aria-label={t('退回理由')} placeholder={t('填写退回理由')}
      readOnly={disabled || !!path.error} value={reason.value} onChange={event => { setRestored(false); reason.update(event.target.value) }} />}
    <div className="flex flex-wrap-reverse items-center justify-between gap-2">
      <Button className="order-last ms-auto" size="sm" disabled={disabled}
        onClick={() => submitDecision(() => send(t('审批通过'), 'accept'), reason)}>{t('审批通过')}</Button>
      {target && <Button size="sm" variant="outline" disabled={disabled || !!path.error || !reason.value.trim()}
        onClick={() => submitDecision(() => send(reason.value.trim(), 'reject'), reason)}>{t('退回{0}', target.title)}</Button>}
    </div>
  </>
}

function Transfer({ disabled, draftKey }: { disabled: boolean, draftKey: string }) {
  const { actors, myActorId, send, roomData, room, session } = useSession()
  const recipient = useDecisionDraft(draftKey + '.recipient')
  const reason = useDecisionDraft(draftKey + '.transfer')
  const [open, setOpen] = useState(!!recipient.value || !!reason.value)
  const choices = actors.filter(a => a.enabled && a.kind === 'human' && a.id !== myActorId &&
    (!roomData?.cloud || a.userId && room) && canReceiveTransfer(session, a.id, room?.invitedIds))
  const target = choices.find(a => String(a.id) === recipient.value)
  if (!choices.length) return null
  return <>
    <Button size="xs" variant="ghost" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>
      {t('转交确认')}
    </Button>
    {open && <>
      <OptionSelect aria-label={t('转交给')} value={target ? recipient.value : ''} onChange={recipient.update} disabled={disabled}
        options={choices.map(a => ({ label: a.displayName + ' #' + a.id, value: String(a.id) }))} />
      <Textarea rows={2} aria-label={t('转交理由')} placeholder={t('填写转交理由')} readOnly={disabled}
        value={reason.value} onChange={event => reason.update(event.target.value)} />
      <Button size="sm" disabled={disabled || !target || !reason.value.trim()}
        onClick={() => target && submitDecision(
          () => send(reason.value.trim(), 'transfer', target.id), recipient, reason)}>
        {t('确认转交')}
      </Button>
    </>}
  </>
}

function ContractApproval({ disabled, text }: { disabled: boolean, text: string }) {
  const view = useSession()
  const gate = view.session.gate!
  const [draft, update] = useDraft('railmark.collab.contract.' + view.myActorId + '.' + gate.id)
  const [edited, setEdited] = useState(!!draft)
  const value = edited ? draft : text
  const title = gate.contract === 'shared' ? t('确认共享契约') : t('确认各仓实际契约')
  return <div className="grid min-w-0 gap-2">
    {view.branches.map((branch, index) =>
      <span key={index} className="text-xs wrap-anywhere">[{index + 1}] {branch}</span>)}
    <Textarea aria-label={title} rows={4} value={value} readOnly={disabled}
      placeholder={t('每行填写一个字段名和类型，例如 page:number')}
      onChange={e => { setEdited(true); update(e.target.value) }} />
    <Button size="sm" className="justify-self-start" disabled={disabled || !value.trim()} onClick={async () => {
      try { await view.send(value, 'contract'); update('') } catch { return }
    }}>{title}</Button>
  </div>
}
