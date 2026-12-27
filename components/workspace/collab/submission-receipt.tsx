import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CircleCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { t } from '@/lib/i18n'
import type { CollabView, CollabSession, OnSubmissionSaved } from '@/lib/collab/types'
import { hasSubmission } from '@/lib/collab/submission-receipt'
import { isArchived } from '@/lib/collab/queue-preferences'
import type { useSessionQueue } from './session-queue'
import { actorName, statusLabel } from './context'

type Directory = ReturnType<typeof useSessionQueue>
type Submission = {
  sessionId: string
  messageId: string
  filters: Directory['filters']
  scope: string
  gateId?: string
}

export function useSubmissionReceipt(view: CollabView, directory: Directory) {
  const { session, myActorId } = view
  const { filters, storageKey, selected } = directory
  const [submission, setSubmission] = useState<Submission>()
  const latest = useRef(0)
  const applies = submission && submission.scope === storageKey && submission.filters === filters &&
    submission.sessionId === session?.id
  useLayoutEffect(() => {
    setSubmission(undefined)
    return () => { latest.current++ }
  }, [session?.id, filters, storageKey])

  function track(onSaved?: OnSubmissionSaved, gateId?: string): OnSubmissionSaved | undefined {
    if (!session || !selected || !['decision', 'active'].includes(filters.filter)) return onSaved
    const attempt = ++latest.current
    setSubmission(undefined)
    return messageId => {
      if (latest.current === attempt) setSubmission({ sessionId: session.id, filters, scope: storageKey, gateId, messageId })
      onSaved?.(messageId)
    }
  }
  const send: CollabView['send'] = (text, action, transferTo, onSaved) =>
    view.send(text, action, transferTo, action === 'abort' ? onSaved : track(onSaved))
  const answerQuestions: CollabView['answerQuestions'] = view.answerQuestions &&
    ((id, gateId, answers, onSaved) => view.answerQuestions!(id, gateId, answers, id === session?.id ? track(onSaved, gateId) : onSaved))
  const receipt = applies && session && !selected && !view.conflict && !view.anchor && !view.docId &&
    (filters.filter === 'decision' || session.status === 'completed') &&
    hasSubmission(session, myActorId, submission.messageId, submission.gateId)
    ? <Receipt view={view} directory={directory} session={session} answers={!!submission.gateId} /> : undefined
  return { send, answerQuestions, receipt }
}

function Receipt({ view, directory, session, answers }: {
  view: CollabView, directory: Directory, session: CollabSession, answers: boolean
}) {
  const archived = isArchived(session, directory.preferences)
  const current = session.stages[session.stageIndex]
  const owner = session.gate?.ownerActorId ?? current?.actorId
  return <ScrollArea className="min-h-0 flex-1">
    <div className="grid min-h-full place-items-center p-6">
      <section className="grid w-full max-w-sm gap-4 wrap-anywhere" role="status">
        <div className="flex items-center gap-2 text-success-soft-foreground">
          <CircleCheck size={20} />{answers ? t('已提交本轮回答') : t('已提交本轮操作')}
        </div>
        <h2 className="text-lg font-semibold">{session.name}</h2>
        {directory.filters.filter === 'decision' && <p>{t('这条协作已移出「待我确认」。')}</p>}
        {view.offline && <p>{t('本机离线 · 待同步')}</p>}
        <p className="border-t border-border pt-4 text-muted">
          {[statusLabel(session, view.myActorId), current?.title, owner && actorName(view, owner)]
            .filter((v, i, a) => v && a.indexOf(v) === i).join(' · ')}
        </p>
        <Button size="sm" className="justify-self-start" onClick={directory.clear}>
          {archived ? t('在已归档中查看') : t('在进行中查看')}<ArrowRight />
        </Button>
      </section>
    </div>
  </ScrollArea>
}
