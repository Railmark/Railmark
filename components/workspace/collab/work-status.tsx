import { useEffect, useState } from 'react'
import { Pause, Play, Square } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { Button } from '@/components/ui/button'
import { isConsultationCancellation, remaining } from '@/lib/collab/consultation'
import { t } from '@/lib/i18n'
import { CollabBotAvatar } from './group-avatar'
import { currentStage, useSession } from './context'
import { ConsultationProgress } from './conversation-progress'
import styles from './composer.module.scss'

export function WorkStatus() {
  const view = useSession()
  if (!view.busy) return null
  const { messages } = view.session
  const last = messages.at(-1)
  if (last?.consultationId) {
    if (isConsultationCancellation(last)) return null
    const opening = messages.find(message => message.id === last.consultationId)
    if (opening?.recipients?.length && last.type !== 'failed') {
      if (!remaining(view.session, opening).length) return null
      return <ConsultationProgress key={opening.id} opening={opening} />
    }
  }
  return <Rotation key={view.session.runId} />
}

function Rotation() {
  const { session, events, actors, setDrawer, readOnly, send } = useSession()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState<boolean>()
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const reduced = useReducedMotion()
  const stopped = paused ?? reduced
  const last = session.messages.at(-1)
  const plan = last?.type === 'plan' ? last : undefined
  const opening = plan?.consultationId && session.messages.find(m => m.id === plan.consultationId)
  const stage = plan?.stageIndex != null ? session.stages[plan.stageIndex] : currentStage(session)
  // Consultation runs serially. Other recipients must not appear to be executing.
  const active = plan?.actorId ?? stage?.actorId
  const ids = opening ? remaining(session, opening).map(i => session.stages[i]?.actorId) : []
  const people = [...new Set([active, ...ids])].flatMap(id => {
    const actor = actors.find(a => a.id === id && a.kind === 'bot')
    return actor ? [actor] : []
  })
  const count = people.length
  const actor = count ? people[index % count] : undefined
  const waiting = !!actor && actor.id !== active
  const event = plan && !waiting
    ? events.findLast(e => e.runId === session.runId && !e.type.startsWith('pi.control.')) : undefined
  const tool = (event?.payload as { toolName?: string } | undefined)?.toolName
  const thinking = event?.type.startsWith('thinking.')
  const label = waiting ? t('等待答复') : thinking ? t('正在思考') :
    event?.type.startsWith('stream.') ? t('正在回复') :
    event?.type.startsWith('tool.') && typeof tool === 'string' ? t('正在使用 {0}', tool) :
    stage ? t('正在处理「{0}」', stage.title) : t('查看工作动态')

  useEffect(() => {
    if (count < 2 || stopped || focused || hover) return
    const timer = window.setInterval(() => setIndex(i => (i + 1) % count), 4100)
    return () => window.clearInterval(timer)
  }, [count, stopped, focused, hover])

  return <div className={styles.work} onPointerEnter={e => setHover(e.pointerType !== 'touch')}
    onPointerLeave={() => setHover(false)}>
    <Button variant="ghost" className={styles.activity} aria-label={t('查看工作动态')}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onClick={() => setDrawer('activity')}>
      <span key={actor?.id} className={styles.item}>
        {actor && <CollabBotAvatar key={reduced ? "still" : "live"} mode={reduced ? "static" : "live"} followPointer={false} size={32} avatar={actor.botConfig?.avatar}
          seed={{ id: actor.id, name: actor.displayName, role: actor.botRole }}
          stateOverride={waiting ? 'waiting' : thinking ? 'thinking' : 'working'} />}
        <span className={styles.copy}>
          {actor && <strong>{actor.displayName}</strong>}
          <span key={label}>{label}</span>
        </span>
      </span>
    </Button>
    <span className="flex-1" />
    {count > 1 && <Button size="icon-xs" variant="ghost" title={stopped ? t('继续轮播') : t('暂停轮播')}
      onClick={() => setPaused(!stopped)}>{stopped ? <Play /> : <Pause />}</Button>}
    {!readOnly && <Button size="icon-xs" variant="ghost" title={t('取消执行')}
      onClick={() => send('', 'abort').catch(() => {})}><Square /></Button>}
  </div>
}
