import { useState } from 'react'
import { ChevronDown, CircleAlert, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { flowParticipant } from '@/lib/collab/consultation'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { actorName, useSession } from './context'
import { canceledRecipients, consultationProgress } from './conversation-flow'
import styles from './conversation-progress.module.scss'

export function cancellationLabel(view: ReturnType<typeof useSession>, message: CollabMessage) {
  const indexes = canceledRecipients(view.session, message)
  if (indexes.length > 1) return t('已取消剩余 {0} 位的咨询', indexes.length)
  const stage = view.session.stages?.[indexes[0]]
  return stage ? t('已取消对「{0}」的咨询', actorName(view, stage.actorId)) : t('已取消咨询')
}

export function ConsultationProgress({ opening }: { opening: CollabMessage }) {
  const view = useSession()
  const { session, busy, readOnly, myActorId, room, consult, send } = view
  const [expanded, setExpanded] = useState(false)
  const [stopping, setStopping] = useState(false)
  const { total, answered, active, pending, failure, waiting } = consultationProgress(session, opening, busy)
  const canAct = myActorId === opening.actorId && !readOnly &&
    flowParticipant(session, myActorId, room?.invitedIds)
  const name = (index: number) => actorName(view, session.stages[index]?.actorId)
  const groups = [
    { label: t('已回复'), indexes: answered },
    { label: t('待重试'), indexes: failure ? [failure.stageIndex!] : [] },
    { label: t('咨询中'), indexes: active == null ? [] : [active] },
    { label: t('等待中'), indexes: waiting },
  ]
  if (!pending.length) return null
  return <section className={styles.progress} data-running={busy}>
    <div className={styles.line}>
      {busy ? <Clock size={16} className="text-accent" /> : <CircleAlert size={16} className="text-danger" />}
      <span role="status">
        {active != null ? t('正在咨询「{0}」', name(active)) : busy ? t('咨询中') :
          failure ? t('「{0}」执行失败，咨询已暂停', name(failure.stageIndex!)) : t('咨询已暂停')}
      </span>
      {canAct && (busy ?
        <Button size="sm" variant="ghost" className={styles.cancel} disabled={stopping} onClick={() => {
          setStopping(true)
          send('', 'abort').catch(() => setStopping(false))
        }}>{t('取消咨询')}</Button> :
        consult && <Button size="sm" variant="secondary"
          onClick={() => consult(session.id, '', undefined, opening.id).catch(() => {})}>
          {t('继续咨询剩余 {0} 位', pending.length)}
        </Button>)}
    </div>
    {failure && <p className={styles.reason}>{failure.text}</p>}
    {total > 1 && <>
      <button type="button" className={styles.toggle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t('{0} 位 Bot 中已有 {1} 位回复', total, answered.length)}
        <ChevronDown size={14} />
      </button>
      {expanded && <ScrollArea className={styles.details} viewportProps={{ tabIndex: 0 }}>
        <dl>
          {groups.map(({ label, indexes }) => indexes.length > 0 && <div key={label}>
            <dt>{label}</dt><dd>{indexes.map(name).join('、')}</dd>
          </div>)}
        </dl>
      </ScrollArea>}
    </>}
  </section>
}
