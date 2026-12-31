import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { CircleAlert } from 'lucide-react'
import { CollabBotAvatar, HumanAvatar } from './group-avatar'
import { useChatScroll } from './use-chat-scroll'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { acknowledgeInboxMessage, inboxMessageKind } from '@/lib/inbox/navigation'
import { actorName, currentStage, time, useSession } from './context'
import { ConversationHeader } from './conversation-header'
import { isConsultationCanceled, isConsultationCancellation, pendingConsultation } from '@/lib/collab/consultation'
import { ConversationLocation } from './conversation-location'
import { ConversationHistory } from './conversation-history'
import { cancellationLabel } from './conversation-progress'
import { QuestionSheet } from './question-sheet'
import { MessageTools } from './message-tools'
import { SummaryPart } from './summary-part'
import { Composer } from './composer'
import { DiscussionMessage, ReplyButton, timeline } from './room-messages'
import { useSeenStatus } from './rooms'
import { allowsSuggestions } from '@/lib/collab/settings'
import { Decision, DocumentCard } from './message-actions'
import { InterventionLabel } from './interventions'
import { MessageReferences } from './message-references'
import { mentions, type Mention } from './mentions'
import styles from './conversation.module.scss'

function subscribeVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify)
  return () => document.removeEventListener('visibilitychange', notify)
}

function subscribeSuggestions(notify: () => void) {
  window.addEventListener('railmark:collab-suggestions', notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener('railmark:collab-suggestions', notify)
    window.removeEventListener('storage', notify)
  }
}

function focusQuestion(message?: HTMLElement) {
  const field = message?.querySelector('[data-question-field]')
  if (!field) return false
  const control = field.querySelector<HTMLElement>('textarea, input:checked') ??
    field.querySelector<HTMLElement>('input, button')
  control?.focus({ preventScroll: true })
  field.scrollIntoView({ block: 'center' })
  return true
}

export function Conversation() {
  const visible = useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => false)
  const view = useSession()
  const { session, anchor } = view
  const inboxKind = inboxMessageKind(session.id, anchor)
  const covered = !!view.docId || view.flowOpen || view.deliveryOpen
  const suggestions = useSyncExternalStore(subscribeSuggestions, () => allowsSuggestions(session.workflowId, view.myActorId), () => false)
  const { viewport, footer, follow, away, bottom, onScroll } = useChatScroll()
  const consumed = useRef<string | undefined>(undefined)
  const [highlight, setHighlight] = useState<{ id: string }>()
  const [restored, setRestored] = useState(0)
  const items = useMemo(() => mentions(view), [session, view.actors, view.branches, view.room?.memberIds])
  const discussion = view.room?.messages
  const messages = useMemo(() => timeline(session.messages, discussion ?? []), [session.messages, discussion])
  const { mark, seen } = useSeenStatus(view.myActorId)
  const gate = session.status === 'blocked' ? session.messages.find(item => item.id === session.gate?.id) : undefined
  const last = session.messages.at(-1)
  const result = inboxKind === 'room' ? undefined : anchor ? session.messages.find(m => m.id === anchor) : last
  const pending = pendingConsultation(session, view.myActorId)
  const paused = session.messages.findLast(m => !m.consultationId && m.commentIndex == null)?.batchEnd
  const cards = session.docs.filter(doc => !session.messages.some(message => message.docId === doc.id))

  // Each successful jump starts a fresh timer, even for the same message.
  // Consuming the anchor must not interrupt the highlight.
  useLayoutEffect(() => {
    if (!highlight) return
    const timer = window.setTimeout(() => setHighlight(undefined), 1400)
    return () => window.clearTimeout(timer)
  }, [highlight])

  useLayoutEffect(() => {
    const el = viewport.current
    if (!anchor || covered) {
      consumed.current = undefined
      return
    }
    if (!visible || !el || !el.clientHeight) return
    // A closing popover can keep the conversation inert until its exit
    // animation completes. Revisit only this pending anchor, then disconnect.
    if (el.closest('[inert]')) {
      const observer = new MutationObserver(() => {
        if (el.closest('[inert]')) return
        observer.disconnect()
        setRestored(value => value + 1)
      })
      for (let node: HTMLElement | null = el; node; node = node.parentElement)
        observer.observe(node, { attributes: true, attributeFilter: ['inert'] })
      return () => observer.disconnect()
    }
    if (consumed.current === anchor) return
    const target = Array.from(el.querySelectorAll<HTMLElement>('[data-message]')).find(item => item.dataset.message === anchor &&
      (!inboxKind || item.hasAttribute('data-room-message') === (inboxKind === 'room')))
    if (!target) return
    if (anchor !== gate?.id || !focusQuestion(target)) {
      target.scrollIntoView({ block: 'center' })
      target.focus({ preventScroll: true })
    }
    if (!target.contains(document.activeElement)) target.focus({ preventScroll: true })
    if (inboxKind && !target.contains(document.activeElement)) return
    consumed.current = anchor
    setHighlight({ id: anchor })
    onScroll()
    acknowledgeInboxMessage(session.id, anchor)
    view.consumeAnchor?.(session.id, anchor)
  }, [anchor, last?.id, discussion, session.id, view.consumeAnchor, covered, visible, restored, inboxKind])

  useLayoutEffect(() => {
    const el = viewport.current
    if (!visible || !el?.clientHeight || covered || !view.room?.isMember || el.closest('[inert]')) return
    if (inboxKind && consumed.current !== anchor) return
    const target = inboxKind === 'gate' ? undefined : view.room.messages.find(message => message.id === anchor)
    const through = target?.seq ?? (!away && !anchor && follow.current ? discussion?.at(-1)?.seq : undefined)
    if (through && view.room.unread && through > view.room.readThrough)
      void view.roomData?.read(session.id, through).catch(() => {})
    if (result && session.messages.indexOf(result) > session.messages.findIndex(m => m.id === seen[session.id]) &&
      (anchor === result.id || (!anchor && !away))) mark(session.id, result.id)
  }, [anchor, away, discussion, view.room?.unread, session.status, result?.id, covered, visible, restored])

  useLayoutEffect(() => {
    const el = viewport.current
    if (covered || anchor || !el) return
    if (last?.answerTo && last.answerTo === gate?.id && !view.busy) {
      const current = Array.from(el.querySelectorAll<HTMLElement>('[data-message]')).find(item => item.dataset.message === gate.id)
      focusQuestion(current)
    } else if (follow.current) el.scrollTop = el.scrollHeight
  }, [last?.id, session.docs.length, view.busy, covered])

  return <>
    {view.offline && <div className={styles.notice}>{t('本机离线 · 待同步')}</div>}
    {view.readOnly && !view.error && (!view.room?.isMember || view.room.readOnly) && <div className={styles.notice}>{t('只读')}</div>}
    <div className={styles.chat}>
      <ConversationHeader />
      <ScrollArea className="h-full" viewportProps={{
        ref: viewport, className: styles.stream, role: 'log', 'aria-label': t('对话接力流'),
        onScroll, size: 0,
      }}>
        <div className={styles.flow}>
          <ConversationHistory key={session.id} messages={messages} render={message => 'seq' in message ?
            <DiscussionMessage key={message.id} message={message} highlighted={highlight?.id === message.id} /> :
            <Message key={message.id} message={message} items={items} suggestions={suggestions}
              highlighted={highlight?.id === message.id} active={gate?.id === message.id} />} />
          {cards.map(doc => <DocumentCard key={doc.id} doc={doc} />)}
          {session.status === 'blocked' && !gate && <Decision />}

          {!pending && (session.status === 'failed' || session.status === 'running') && !view.busy && !view.readOnly && <Button className="self-start" size="sm"
            onClick={() => view.send('', 'retry').catch(() => {})}>{paused ? t('继续接力 · {0}', currentStage(session)?.title) : t('原位重试本轮')}</Button>}
        </div>
      </ScrollArea>
      <div ref={footer} className={styles.footer}>
        <ConversationLocation gate={covered ? undefined : gate} viewport={viewport} footer={footer} away={away} bottom={bottom} />
        {session.status !== 'completed' || (view.room?.isMember && !view.room.readOnly) ? <Composer /> :
          <p className="text-center text-xs text-muted">{t('已完成')}</p>}
      </div>
    </div>
  </>
}

export function Message({ message, items, active, highlighted, suggestions }: {
  message: CollabMessage, items: Mention[], active: boolean, highlighted: boolean, suggestions: boolean
}) {
  const view = useSession()
  if (isConsultationCancellation(message)) return <div tabIndex={-1} data-message={message.id}
    data-highlight={highlighted} className={styles.canceled}>
    {cancellationLabel(view, message)}<time>{time(new Date(message.createdAt))}</time>
  </div>
  const canceled = isConsultationCanceled(view.session, message)
  const actor = view.actors.find(item => item.id === message.actorId)
  const human = message.type === 'human'
  const mine = human && message.actorId === view.myActorId
  const doc = view.session.docs.find(item => item.id === message.docId)
  const label = actorName(view, message.actorId)
  const summary = message.type === 'summary'
  const tools = !canceled && !summary && <div className={styles.tools}>
    {mine && <time>{time(new Date(message.createdAt))}</time>}
    <MessageTools message={message} suggestions={suggestions} />
    <ReplyButton id={message.id} />
  </div>
  const bubble = <div className={styles.bubble} data-type={message.type}>
    {message.intervention && <InterventionLabel message={message} />}
    {message.type === 'failed' && <CircleAlert size={14} className="mr-1 inline text-danger" />}
    {(!message.questions || message.text !== '请按题单补充确认，答完后继续。') &&
      (canceled ? message.text : <MessageReferences text={message.text} items={items} />)}
    {message.referenceId && !canceled && <Button size="xs" variant="ghost"
      onClick={() => view.select(view.session.id, undefined, message.referenceId)}>{t('查看原意见')}</Button>}
    {!active && message.questions && <QuestionSheet message={message} disabled />}
    {active && <Decision message={message} />}
  </div>
  return <article data-message={message.id} data-highlight={highlighted} data-human={mine} data-summary={summary}
    className={styles.row} tabIndex={-1}>
    {!mine && (human || actor?.kind === 'human' ? <HumanAvatar name={label} id={message.actorId} size={32} /> :
      <CollabBotAvatar avatar={actor?.botConfig?.avatar} seed={{ name: label, id: actor?.id, role: actor?.botRole }} size={32} />)}
    <div className={styles.body}>
      {mine ? tools : <div className={styles.meta}>
        <strong>{label}</strong>
        <time>{time(new Date(message.createdAt))}</time>
        {message.consultationId && <span>{t('咨询')}</span>}
        {tools}
      </div>}
      {summary && !canceled ? <SummaryPart message={message} suggestions={suggestions}>{bubble}</SummaryPart> : bubble}
      {doc && (canceled ? <div>{doc.title} v{doc.version} · {doc.summary}</div> : summary
        ? <SummaryPart message={message} part={{ kind: 'document', docId: doc.id }} scope={doc.title + ' v' + doc.version}>
          <DocumentCard doc={doc} />
        </SummaryPart> : <DocumentCard doc={doc} />)}
      {summary && (!message.consultationId || !!message.unverifiedItems?.length) && <section className={styles.unchecked} aria-label={t('未核对项')}>
        <strong>{t('未核对项')}</strong>
        {message.unverifiedItems?.length
          ? <ul>{message.unverifiedItems.map((item, index) => <li key={index}>
            {canceled ? item : <SummaryPart message={message} part={{ kind: 'unchecked', index }}
              scope={t('未核对项 {0}', index + 1)}>{item}</SummaryPart>}
          </li>)}</ul>
          : <p>{message.unverifiedItems ? t('本轮无跳过项') : t('本轮未核对项待补充')}</p>}
      </section>}
    </div>
  </article>
}
