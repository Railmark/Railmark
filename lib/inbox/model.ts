import type { NoticeSettings } from '../collab/settings'
import { groupNotices, type GroupNotice } from '../collab/settings-notices'
import type { Notice } from '../discussion/inbox'
import { t } from '../i18n'
import { latestSessions, workMember, type MemberWork } from './model-pending'
import { reviewItems } from './model-review-items'
import type { InboxFilter, InboxItem, InboxSource, ReviewEvent } from './types'

export { deriveReviewEvents } from './model-review'

export interface InboxInput extends MemberWork {
  settings: NoticeSettings
  seen: Record<string, string>
  comments: Notice[]
  history: ReviewEvent[]
  readIds: ReadonlySet<string>
}

function replyLabel(mentioned: boolean, replied: boolean) {
  if (mentioned && replied) return t('回复并提及了你')
  return mentioned ? t('提到了你') : t('回复了你')
}

function groupAction(kind: GroupNotice['kind']) {
  switch (kind) {
    case 'failed': return t('执行失败')
    case 'completed': return t('执行完成')
    case 'intervention': return t('等待人工介入')
    case 'step': return t('Bot 节点执行')
    case 'invite': return t('邀请你加入群聊')
    default: return t('群讨论')
  }
}

function addGroupItems(input: InboxInput, rows: Map<string, InboxItem>, requirements: ReadonlyMap<number, unknown>) {
  const { actors, actorId, sessions, rooms, settings, seen, readIds } = input
  const names = new Map(actors.map(actor => [actor.id, actor.displayName]))
  const visible = [...latestSessions(sessions).values()].filter(s => requirements.has(s.requirementId))
  for (const notification of groupNotices(visible, rooms ?? {}, settings, seen, actorId, true)) {
    const { session, message, createdAt, kind, text } = notification
    const messageId = notification.id
    const key = session.id + ':' + messageId
    // Terminal execution and the approval result can be the same formal decision.
    if (!message && rows.has('result:' + key)) continue
    const id = (message ? 'group:' : 'activity:') + key
    const mentioned = !!message?.mentions.includes(actorId)
    const replied = message?.replyActorId === actorId
    const direct = kind === 'message' && (mentioned || replied)
    const entry = message ?? notification.activity
    rows.set(id, {
      id, createdAt,
      source: direct ? 'mentions' : 'other',
      target: { kind: message ? 'room' : 'gate', sessionId: session.id, messageId },
      action: direct ? replyLabel(mentioned, replied) : groupAction(kind),
      title: session.requirementKey + ' · ' + session.name, author: names.get(entry?.actorId ?? 0),
      excerpt: kind === 'invite' ? undefined : text ?? entry?.text,
      unread: !notification.read && !readIds.has(id), pending: false, desktop: direct ? 'mentions' : undefined,
    })
  }
}

export function buildInbox(input: InboxInput): InboxItem[] {
  const { data, comments } = input
  const rows = new Map<string, InboxItem>()
  const reqs = new Map(data.requirements.map(req => [req.id, req]))
  for (const comment of comments) {
    const req = reqs.get(comment.requirementId)
    if (!req) continue
    const id = 'comment:' + comment.id
    rows.set(id, {
      id, source: 'mentions', target: { kind: 'comment', requirementId: req.id, commentId: comment.id },
      createdAt: comment.createdAt, title: req.key + ' · ' + req.title,
      action: replyLabel(comment.mentioned, comment.repliedToMe ?? !comment.mentioned),
      author: comment.authorName, excerpt: comment.excerpt,
      unread: !comment.readAt, pending: false, desktop: 'mentions',
    })
  }
  if (workMember(input)) {
    for (const row of reviewItems(input)) rows.set(row.id, row)
    addGroupItems(input, rows, reqs)
  }
  return [...rows.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    || a.source.localeCompare(b.source) || a.id.localeCompare(b.id))
}

export function filterInbox(items: InboxItem[], state: InboxFilter, source: InboxSource | 'all') {
  return items.filter(item => (state === 'all' || item[state]) && (source === 'all' || item.source === source))
}

export function inboxCounts(items: InboxItem[]) {
  const counts = { all: items.length, unread: 0, pending: 0 }
  for (const item of items) {
    if (item.unread) counts.unread++
    if (item.pending) counts.pending++
  }
  return counts
}
