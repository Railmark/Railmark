import { MessageSquareReply, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OverflowTip } from '@/components/ui/tip'
import { t } from '@/lib/i18n'
import { useIsDesktopRuntime } from '@/lib/cloud/runtime'
import { consultTargets } from '@/lib/collab/guest-consult'
import type { CollabMessage } from '@/lib/collab/types'
import type { MessagePart } from '@/lib/collab/message-part'
import { discussionText, readDiscussionReply, replyPartText } from '@/lib/collab/reply-part'
import { actorName, time, useSession } from './context'
import type { RoomMessage } from './rooms'
import { MessageReferences } from './message-references'
import { ConsultButton, CopyMessage } from './message-tools'
import { InterventionActions } from './interventions'
import { RoomFile } from './room-files'
import { HumanAvatar } from './group-avatar'
import styles from './conversation.module.scss'

export function timeline(messages: CollabMessage[], discussion: RoomMessage[]) {
  const result: (CollabMessage | RoomMessage)[] = []
  let next = 0
  for (const message of messages) {
    const time = Date.parse(message.createdAt)
    while (next < discussion.length && Date.parse(discussion[next].createdAt) < time) {
      result.push(discussion[next++])
    }
    result.push(message)
  }
  return [...result, ...discussion.slice(next)]
}

export function Quote({ id, part, dismiss }: { id: string, part?: MessagePart, dismiss?: () => void }) {
  const view = useSession()
  const source = view.room?.messages.find(m => m.id === id) ?? view.session.messages.find(m => m.id === id)
  const text = part ? replyPartText(view.session, id, part)
    : source && 'kind' in source ? discussionText(view.session, source) : source?.text
  return <div className="flex min-w-0 items-center gap-1 text-xs text-muted">
    {source && text ? <button type="button" className="min-w-0 truncate border-s-2 border-default ps-2 text-start"
      onClick={() => view.select(view.session.id, undefined, source.id)}>
      <OverflowTip className="block truncate" text={part ? text : undefined}>{actorName(view, source.actorId)} · {text}</OverflowTip>
    </button> : <span>{t('原消息不可用')}</span>}
    {dismiss && <Button size="icon-xs" variant="ghost" aria-label={t('取消引用')} onClick={dismiss}><X /></Button>}
  </div>
}

export function ReplyButton({ id, part, scope }: { id: string, part?: MessagePart, scope?: string }) {
  const { room, reply } = useSession()
  if (!room?.isMember || room.readOnly) return null
  const label = scope ? t('{0} · {1}', t('引用回复'), scope) : t('引用回复')
  return <Button size="icon-xs" variant="ghost" title={label} aria-label={label} onClick={() => reply(id, part)}>
    <MessageSquareReply />
  </Button>
}

export function DiscussionMessage({ message, highlighted }: { message: RoomMessage, highlighted: boolean }) {
  const view = useSession()
  const desktop = useIsDesktopRuntime()
  const canConsult = consultTargets(view, desktop).guests.length > 0
  const label = actorName(view, message.actorId)
  const mine = view.myActorId === message.actorId
  const body = readDiscussionReply(view.session, message.replyTo, message.text)
  if (message.kind === 'invite') return <div tabIndex={-1} data-message={message.id} data-room-message
    className="text-center text-xs text-muted" data-highlight={highlighted}>
    {t('{0} 邀请了 {1} 加入群聊', label, actorName(view, message.mentions[0]))}
  </div>
  return <article data-message={message.id} data-highlight={highlighted} data-human={mine} data-room-message
    className={styles.row} tabIndex={-1}>
    {!mine && <HumanAvatar name={label} id={message.actorId} size={32} />}
    <div className={styles.body}>
      <div className={styles.meta}>
        {!mine && <strong>{label}</strong>}
        <time>{time(new Date(message.createdAt))}</time>
        <span>{t('群讨论')}</span>
        <div className={styles.tools}>
          <CopyMessage text={body.text} />
          {canConsult && <ConsultButton draft={{ referenceId: message.id }} />}
          <ReplyButton id={message.id} />
          {message.kind === 'message' && <InterventionActions key={view.session.stageIndex + ':' + view.session.gate?.id} source={message} />}
        </div>
      </div>
      <div className={styles.bubble} data-type="human">
        {message.replyTo && <Quote id={message.replyTo} part={body.part} />}
        {message.kind === 'file' ? <RoomFile message={message} /> : <MessageReferences text={body.text} />}
      </div>
    </div>
  </article>
}
