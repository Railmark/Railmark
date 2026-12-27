import { useLayoutEffect, useRef, useState } from 'react'
import { flowParticipant } from '@/lib/collab/participants'
import { currentTurn, turnQueue, type Instruction } from '@/lib/collab/turn-queue'
import { displayError, t } from '@/lib/i18n'
import { readableError } from '@/lib/utils'
import { useSession } from './context'
import { readDraft, writeDraft } from './drafts'

type View = ReturnType<typeof useSession>

function piTurnAllowed(view: View, plan: View['session']['messages'][number]) {
  const { session, myActorId } = view
  if (session.status === 'running' && !session.gate) return true
  if (session.status === 'completed' || (session.gate && session.gate.ownerActorId !== myActorId) ||
      plan.stageIndex == null || session.stages[plan.stageIndex]?.actorId !== plan.actorId) return false
  // Consultations and revisions can run while the workflow stays at its decision gate.
  if (plan.consultationId) {
    const opening = session.messages.find(item => item.id === plan.consultationId)
    return opening?.type === 'human' && opening.actorId === myActorId && opening.recipients?.includes(plan.stageIndex)
  }
  return plan.commentIndex != null && session.comments[plan.commentIndex]?.actorId === myActorId
}

function activeTurn(view: View, dock: boolean) {
  const { session, actors, myActorId, room, busy, readOnly } = view
  const plan = session.messages.at(-1)
  if (!busy || readOnly || room?.readOnly || (room && !room.isMember) || !session.runId ||
      plan?.type !== 'plan' || !flowParticipant(session, myActorId, room?.invitedIds)) return
  const bot = actors.find(a => a.id === plan.actorId && a.kind === 'bot' && a.enabled)
  const me = actors.find(a => a.id === myActorId && a.kind === 'human' && a.enabled)
  if (!bot || !me) return
  const pi = bot.botEngine === 'pi'
  const ready = !pi || (!view.piWaiting && view.piRunId === session.runId && !!view.control)
  if (pi ? !piTurnAllowed(view, plan) || (!ready && !view.piWaiting) : !currentTurn(session)) return
  const key = pi ? 'railmark.collab.pi.' + myActorId + '.' + session.runId + (dock ? '.dock' : '')
    : 'railmark.collab.instruction.' + JSON.stringify([myActorId, session.id, session.runId, plan.id, bot.id, dock])
  return { key, pi, ready, bot, me, runId: session.runId }
}

export function useTurn(view: View, dock: boolean) {
  const active = activeTurn(view, dock)
  const [pinned, setPinned] = useState<{ key: string, name: string }>()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [choice, choose] = useState<{ key: string, action: Instruction['action'] }>()
  const [feedback, setFeedback] = useState<{ key: string, message: string }>()
  const [pending, setPending] = useState(false)
  const [queued, setQueued] = useState<{ key: string, items: Instruction[] }>()
  const lock = useRef(false)
  const hidden = view.readOnly || view.room?.readOnly || (view.room && !view.room.isMember)
  const key = hidden ? undefined : pinned?.key ?? active?.key
  const stale = !!key && key !== active?.key
  const text = key ? drafts[key] ?? readDraft(key) : ''
  const action = choice && choice.key === key ? choice.action : 'follow_up'
  const message = feedback && feedback.key === key ? feedback.message : undefined

  // A restored draft belongs to its original recipient even before the first edit.
  useLayoutEffect(() => {
    if (active && !pinned && text) setPinned({ key: active.key, name: active.bot.displayName })
  }, [active, pinned, text])

  function update(next: string) {
    if (!key) return
    setDrafts(current => ({ ...current, [key]: next }))
    writeDraft(key, next)
    setPinned(current => next && active ? { key, name: active.bot.displayName } : current?.key === key ? undefined : current)
    setFeedback(undefined)
  }

  async function submit(cancel?: Instruction) {
    const body = text.trim()
    if (lock.current || !active?.ready) return
    if (cancel ? active.pi || cancel.actorId !== active.me.id
      : stale || !body || (!active.pi && body.length > 2000)) return
    lock.current = true
    setPending(true)
    setFeedback(undefined)
    try {
      if (active.pi) await view.control!(view.session.id, active.runId, action, body)
      else {
        const item = cancel ?? {
          id: crypto.randomUUID(), actorId: active.me.id, action, text: body,
        }
        const items = await turnQueue(view.session, active.me.id, active.me.teamId, cancel ? 'cancel' : 'queue', item)
        setQueued({ key: active.key, items })
        if (cancel) return
      }
      update('')
      choose(current => current?.key === active.key ? undefined : current)
      setFeedback({ key: active.key, message: active.pi ? t('已提交给 {0}', active.bot.displayName) : t('已加入本轮队列') })
    } catch (error) {
      setFeedback({ key: active.key, message: displayError(readableError(error)) })
    } finally {
      lock.current = false
      setPending(false)
    }
  }

  return {
    active, key, stale, text, action, pending, message, update, submit, queued,
    name: stale ? pinned?.name : active?.bot.displayName,
    resume: () => setPinned(undefined),
    select: (action: Instruction['action']) => { if (key) choose({ key, action }) },
  }
}

export type Turn = ReturnType<typeof useTurn>
