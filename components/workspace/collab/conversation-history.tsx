import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { isConsultationCancellation, pendingConsultation } from '@/lib/collab/consultation'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { useSession } from './context'
import { ConsultationProgress } from './conversation-progress'
import { consultationBoundary, history, type Entry, type Fold } from './conversation-flow'
import styles from './conversation.module.scss'

function supersededFailures(messages: CollabMessage[]) {
  const continued = new Set<string>()
  const hidden = new Set<string>()
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]
    const id = message.consultationId
    if (!id) continue
    if (message.type === 'plan' || message.type === 'summary' || isConsultationCancellation(message))
      continued.add(id)
    else if (message.type === 'failed' && continued.has(id)) hidden.add(message.id)
  }
  return hidden
}

function CompletedSteps({ fold, render }: { fold: Fold, render: (entry: Entry) => ReactNode }) {
  const { anchor } = useSession()
  const reveal = !!anchor && fold.entries.some(entry => entry.id === anchor)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (reveal) setOpen(true)
  }, [reveal])
  return <>
    <div className={styles.divider}>
      <button type="button" aria-expanded={open || reveal} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} />
        {t('已完成 {0} 步', fold.titles.length)}
        <span>{fold.titles.join(' · ')}</span>
      </button>
    </div>
    {(open || reveal) && fold.entries.map(render)}
  </>
}

export function ConversationHistory({ messages, render }: { messages: Entry[], render: (entry: Entry) => ReactNode }) {
  const { session, myActorId, anchor, busy } = useSession()
  const sections = useMemo(() => history(session, messages, myActorId), [session, messages, myActorId])
  const superseded = useMemo(() => supersededFailures(session.messages), [session.messages])
  const boundary = consultationBoundary(session)
  const pending = busy ? undefined : pendingConsultation(session, myActorId)
  const last = session.messages.at(-1)
  const paused = pending && last?.consultationId === pending.id && last.type === 'failed' ? pending : undefined
  const [revealed, setRevealed] = useState<string>()
  useLayoutEffect(() => {
    if (anchor && session.messages.some(message => message.id === anchor && message.consultationId))
      setRevealed(anchor)
  }, [anchor, session.messages])
  return <>
    {sections.map(section => {
      if ('entries' in section)
        return <CompletedSteps key={section.entries[0].id} fold={section} render={render} />
      if ('seq' in section || !section.consultationId) return render(section)
      // A resumed run can be busy before the next plan is saved.
      const retrying = busy && section.id === last?.id && section.type === 'failed' && !isConsultationCancellation(section)
      const hidden = section.type === 'plan' || retrying || superseded.has(section.id)
      if (hidden && section.id !== anchor && section.id !== revealed) return null
      if (paused && section === last) return <div key={section.id}
        data-message={section.id} tabIndex={-1}>
        <ConsultationProgress opening={paused} />
      </div>
      if (section.id === boundary) return <div key={section.id} className={styles.consultation}>
        <div className={styles.divider}>{t('{0} · 咨询记录', session.stages[session.stageIndex]?.title)}</div>
        {render(section)}
      </div>
      return render(section)
    })}
    {pending && !paused && <ConsultationProgress opening={pending} />}
  </>
}
