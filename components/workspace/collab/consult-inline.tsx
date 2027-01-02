import { useLayoutEffect, type RefObject } from 'react'
import { ArrowUp, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { t } from '@/lib/i18n'
import type { ConsultDraft } from '@/lib/collab/guest-consult'
import { actorName, type useSession } from './context'
import { useConsultDesk } from './consult-desk'
import { consultOptions } from './consult-options'
import { ConsultFile } from './consult-file'
import styles from './composer.module.scss'

export function useInlineConsult(view: ReturnType<typeof useSession>, dock: boolean,
  input: RefObject<HTMLTextAreaElement | null>, consume: (draft: ConsultDraft) => void) {
  const desk = useConsultDesk(view, dock)
  const draft = dock ? undefined : view.consultDraft
  const { openConsult, busy } = view
  const { eligible, bot, guest, stages, stage, ready, reference, quote, invalidReference, tooLong, item } =
    consultOptions(view, draft ?? {}, desk.targets)
  const text = draft?.question ?? ''
  const disabled = !!desk.active
  const focus = () => input.current?.focus({ preventScroll: true })
  const exit = () => {
    openConsult(undefined, draft)
    desk.clearError()
    focus()
  }
  function update(change: Partial<ConsultDraft>) {
    if (!draft) return
    desk.clearError()
    openConsult({ ...draft, quote: draft.quote ?? (draft.part ? quote : undefined), ...change }, draft)
  }
  useLayoutEffect(() => {
    if (draft) focus()
  }, [!!draft, draft?.referenceId, draft?.part])

  function submit(action: 'send' | 'queue') {
    if (!draft || disabled || (action === 'send' && busy)) return
    const entry = item()
    if (!entry) return
    void desk.submit(entry, action, () => {
      openConsult(undefined, draft)
      if (draft.origin) consume(draft)
    })
  }

  const hint = invalidReference ? t('咨询已更新，请核对最新消息')
    : !eligible.length ? t('当前没有可咨询的 Bot')
    : (!bot && draft?.actorId != null) || (draft?.stageId && !stage) ? t('咨询对象已变更，请重新选择')
    : tooLong ? t('请输入 1 至 8000 字的消息')
    : guest ? t('临时 Bot 仅分析本次提问和引用。结果由你决定是否分享。')
    : t('咨询不会推进流程，发送可能产生费用。')
  const header = draft && <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
    {reference && !invalidReference ? <button type="button" className="min-w-0 flex-1 truncate border-s-2 border-default ps-2 text-start"
      onClick={() => view.select(view.session.id, undefined, reference.id)}>
      <OverflowTip className="block truncate" text={quote}>{actorName(view, reference.actorId)} · {quote}</OverflowTip>
    </button> : <span className="flex-1">{draft.referenceId ? t('原消息不可用') : t('咨询')}</span>}
    <Button size="icon-xs" variant="ghost" title={t('取消咨询')} onClick={exit}><X /></Button>
  </div>
  const controls = draft && <>
    <Select aria-label={t('选择咨询 Bot')} className={styles.consultTarget}
      disabled={!eligible.length || draft.suggested || disabled} value={bot ? String(bot.id) : ''}
      onValueChange={value => { update({ actorId: Number(value), stageId: undefined }); focus() }}>
      <SelectTrigger aria-label={t('选择咨询 Bot')}><SelectValue placeholder={t('选择咨询 Bot')} /></SelectTrigger>
      <SelectContent>{eligible.map(actor => {
        const label = '@' + actor.displayName + (desk.targets.guests.includes(actor) ? ' · ' + t('临时 Bot') : '')
        return <SelectItem key={actor.id} value={String(actor.id)} textValue={label}>{label}</SelectItem>
      })}</SelectContent>
    </Select>
    {stages.length > 1 && <Select className={styles.consultTarget} aria-label={t('选择核对节点')}
      disabled={disabled} value={stage?.id ?? ''} onValueChange={stageId => update({ stageId })}>
      <SelectTrigger aria-label={t('选择核对节点')}><SelectValue placeholder={t('选择核对节点')} /></SelectTrigger>
      <SelectContent>{stages.map(s =>
        <SelectItem key={s.id} value={s.id!} textValue={s.title}>{s.title}</SelectItem>)}</SelectContent>
    </Select>}
    {bot && !disabled && <ConsultFile key={JSON.stringify([draft.referenceId, bot.id, stage?.id])}
      onAdd={body => { update({ question: [text, body].filter(Boolean).join('\n') }); focus() }} />}
    <Button size="xs" className="ms-auto" variant="ghost" disabled={!ready || disabled}
      tooltip={t('仅在本机排队，稍后手动发送')} aria-label={t('加入队列')} onClick={() => submit('queue')}>{t('加入队列')}</Button>
    <Button size="sm" disabled={!ready || disabled || busy} aria-label={t('发送咨询')}
      onClick={() => submit('send')}><ArrowUp />{t('发送咨询')}</Button>
  </>
  return {
    active: !!draft, text, history: desk.history, controls, header, exit, disabled,
    notice: desk.error || (draft ? hint : ''), update: (question: string) => update({ question }),
    send: () => submit('send'), available: !!desk.targets.bots.length,
  }
}
