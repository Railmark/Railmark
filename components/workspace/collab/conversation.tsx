import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, CircleAlert, Pencil, Square, TriangleAlert } from 'lucide-react'
import { Chip } from '@heroui/react/chip'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { CollabMessage } from '@/lib/collab/types'
import { t } from '@/lib/i18n'
import { BotCharacterAvatar } from '../team/bot-character-avatar'
import { actorName, currentStage, statusLabel, time, useSession } from './context'
import { QueueToggle, RenameInput } from './session-queue'
import { Composer } from './composer'
import { Decision, DocumentCard } from './message-actions'
import { mentions, references, type Mention } from './mentions'
import styles from './conversation.module.scss'

export function Conversation() {
  const view = useSession()
  const { session, anchor } = view
  const viewport = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const consumed = useRef<string | undefined>(undefined)
  const [highlight, setHighlight] = useState(anchor)
  const items = useMemo(() => mentions(view), [session, view.actors, view.branches])
  const gate = session.status === 'blocked' ? session.messages.find(item => item.id === session.gate?.id) : undefined
  const last = session.messages.at(-1)
  const cards = session.docs.filter(doc => !session.messages.some(message => message.docId === doc.id))

  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    if (!anchor) {
      consumed.current = undefined
      return
    }
    if (consumed.current === anchor) return
    const target = Array.from(el.querySelectorAll<HTMLElement>('[data-message]')).find(item => item.dataset.message === anchor)
    if (!target) return
    consumed.current = anchor
    setHighlight(anchor)
    target.scrollIntoView({ block: 'center' })
    target.focus({ preventScroll: true })
    follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 64
    view.consumeAnchor?.(session.id, anchor)
  }, [anchor, last?.id, session.id, view.consumeAnchor])

  useLayoutEffect(() => {
    const el = viewport.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [last?.id, session.docs.length])

  return <>
    <ConversationHeader />
    <ScrollArea className="flex-1" viewportProps={{
      ref: viewport, className: styles.stream, role: 'log', 'aria-label': t('对话接力流'),
      onScroll: event => {
        const el = event.currentTarget
        follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 64
      },
    }}>
      <div className={styles.flow}>
        {session.messages.map(message => <Message key={message.id} message={message} items={items}
          highlighted={highlight === message.id} active={gate?.id === message.id} />)}
        {cards.map(doc => <DocumentCard key={doc.id} doc={doc} />)}
        {session.status === 'blocked' && !gate && <Decision />}

        {session.status === 'running' && view.busy && <Button className={styles.duty} size="xs" variant="ghost" onClick={() => view.setDrawer('activity')}>
          <span className={styles.pulse} />{t('查看工作动态')}
        </Button>}
        {(session.status === 'failed' || session.status === 'running') && !view.busy && !view.readOnly && <Button className="self-start" size="sm" disabled={view.busy || view.readOnly}
          onClick={() => view.send('', 'retry').catch(() => {})}>{t('原位重试本轮')}</Button>}
      </div>
    </ScrollArea>
    {session.status !== 'completed' && <Composer />}
  </>
}

function ConversationHeader() {
  const view = useSession()
  const { session, drawer, setDrawer } = view
  const [rename, setRename] = useState(false)
  const stage = currentStage(session)
  const actor = view.actors.find(item => item.id === stage?.actorId)
  return <>
    <header className={styles.head}>
      <QueueToggle />
      {rename ? <RenameInput session={session} done={() => setRename(false)} /> :
        <Button className={styles.title} variant="ghost" onClick={() => setRename(true)} disabled={view.readOnly}
          aria-label={t('重命名会话')}>
          <span title={session.name} className="truncate">{session.name}</span><Pencil size={13} />
        </Button>}
      <Button className="max-w-[30%] font-mono" size="xs" variant="secondary" onClick={() => view.openRequirement(session.requirementId)}>
        <span className="truncate">{session.requirementKey}</span>
      </Button>
      <Button className="ml-auto shrink-0" size="xs" variant="secondary" aria-expanded={!!drawer}
        onClick={() => setDrawer(drawer ? undefined : 'activity')}>{t('动态与资料')}</Button>
    </header>
    <div className={styles.status}>
      <ScrollArea horizontal className={styles.stages} viewportProps={{ 'aria-label': t('门禁阶段进度') }}>
        <div className="flex items-center gap-1">
          {session.stages.map((item, i) => {
            const done = i < session.stageIndex || session.status === 'completed'
            return <span key={i} className="flex items-center gap-1" data-done={done} aria-current={i === session.stageIndex ? 'step' : undefined}>
              {i > 0 && <ChevronRight size={12} />}{item.title}{done && <Check size={12} />}
            </span>
          })}
        </div>
      </ScrollArea>
      <Chip variant="soft" size="sm" color={session.status === 'blocked' ? 'warning' : session.status === 'running' ? 'success' : 'default'}
        className="min-w-0">
        <Chip.Label className="truncate text-xs">
          {actor?.displayName} · {actor?.botEngine && actor.botEngine + ' · '}{statusLabel(session, view.myActorId)}
        </Chip.Label>
      </Chip>
      {view.busy && !view.readOnly && <Button size="icon-xs" title={t('取消执行')} variant="ghost" onClick={() => view.send('', 'abort').catch(() => {})}><Square /></Button>}
    </div>
    {view.offline && <div className={styles.notice}>{t('本机离线 · 待同步')}</div>}
    {view.readOnly && !view.error && <div className={styles.notice}>{t('只读')}</div>}
  </>
}

function Message({ message, items, active, highlighted }: {
  message: CollabMessage, items: Mention[], active: boolean, highlighted: boolean
}) {
  const view = useSession()
  const actor = view.actors.find(item => item.id === message.actorId)
  const human = message.type === 'human'
  const doc = view.session.docs.find(item => item.id === message.docId)
  const label = actorName(view, message.actorId)
  const role = actor?.botConfig?.roleLabel ?? view.session.stages.find(item => item.actorId === message.actorId)?.title
  return <article data-message={message.id} data-highlight={highlighted} data-human={human}
    className={styles.row} tabIndex={-1}>
    {human ? <span className={styles.avatar}>{Array.from(label)[0]}</span> :
      <BotCharacterAvatar avatar={actor?.botConfig?.avatar} seed={{ name: label, id: actor?.id, role: actor?.botRole }} size={34} />}
    <div className={styles.body}>
      <div className={styles.meta}>
        <strong>{label}</strong>
        {!human && role && <Chip size="sm" variant="secondary"><Chip.Label className="text-[11px]">{role}</Chip.Label></Chip>}
        <time>{time(new Date(message.createdAt))}</time>
      </div>
      <div className={styles.bubble} data-type={message.type}>
        {message.type === 'failed' && <CircleAlert size={14} className="mr-1 inline text-danger" />}
        {references(message.text, items).map((item, i) => typeof item === 'string' ? item :
          <Reference item={item} key={i} />)}
        {active && <Decision message={message} />}
      </div>
      {doc && <DocumentCard doc={doc} />}
      {message.type === 'summary' && <section className={styles.unchecked} aria-label={t('未核对项')}>
        <strong><TriangleAlert size={14} />{t('未核对项')}</strong>
        <ul>{(message.unverifiedItems?.length ? message.unverifiedItems : [message.unverifiedItems ? t('本轮无跳过项') : t('本轮未核对项待补充')]).map((item, i) => <li key={i}>{item}</li>)}</ul>
      </section>}
    </div>
  </article>
}

function Reference({ item }: { item: Mention }) {
  const view = useSession()
  if (item.actor) return <span className={styles.reference}>@{item.token}</span>
  return <button type="button" className={styles.reference} onClick={() => {
    if (item.doc) view.openDoc(item.doc, undefined, item.anchor)
    else view.openRequirement(view.session.requirementId)
  }}>@{item.token}</button>
}
