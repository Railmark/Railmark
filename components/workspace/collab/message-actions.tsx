import { useState } from 'react'
import { ArrowRight, ClipboardCheck, FileText, Lock, Workflow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Chip } from '@heroui/react/chip'
import type { CollabDoc, CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { needsRetest } from '@/lib/collab/documents'
import { actorName, latestDoc, useSession } from './context'
import { VerificationDecision } from './verification-decision'
import { useDraft } from './drafts'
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
  const [override, setOverride] = useState(false)
  const [reason, setReason] = useDraft('railmark.collab.override.' + view.myActorId + '.' + gate?.id)
  if (!gate) return null
  const responsible = gate.ownerActorId === view.myActorId
  const disabled = !responsible || view.busy || !!view.readOnly
  const stale = view.staleReport ?? needsRetest(view.session)
  const redteam = gate.kind === 'redteam'

  return <section className={styles.decision} aria-label={t('待拍板')}>
    <strong>{responsible ? t('待我拍板') : t('待 {0} 拍板', actorName(view, gate.ownerActorId))}</strong>
    {gate.reason !== message?.text && <p>{gate.reason}</p>}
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
      {view.canOverride && <Button size="xs" variant="outline" disabled={view.busy || view.readOnly}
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
  </section>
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
