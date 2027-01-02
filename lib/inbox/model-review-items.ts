import { t } from '../i18n'
import { latestSessions, type MemberWork } from './model-pending'
import { deriveReviewEvents, gateResolution, handoffHistory, handoffOrigin, handoffResolution } from './model-review'
import type { InboxItem, ReviewEvent } from './types'

function action(event: ReviewEvent) {
  switch (event.status) {
    case 'approved': return t('审核通过')
    case 'rejected': return t('审核退回')
    case 'approval': return t('审批请求')
    case 'acceptance': return t('验收审批')
    case 'redteam': return t('风险评审')
    case 'product': return t('提请交接确认')
    case 'returned': return t('交接已退回')
    case 'confirmed': return t('交接已确认')
    case 'stale': return t('交接需重新提交')
    default: return t('协作确认')
  }
}

function pendingLabel(event: ReviewEvent) {
  switch (event.status) {
    case 'approval': return t('待我审批')
    case 'returned': return t('待补充')
    case 'confirmed': return t('待我继续')
    case 'stale': return t('待重新提交')
    default: return t('待我确认')
  }
}

function historyLabel(outcome: ReviewEvent['outcome']) {
  switch (outcome) {
    case 'approved': return t('已通过')
    case 'rejected': return t('已退回')
    case 'transferred': return t('已转交')
    case 'completed': return t('已完成')
    case 'canceled': return t('已取消')
    case 'superseded': return t('已失效')
    default: return t('已暂停')
  }
}

export function reviewItems(input: MemberWork & { history: ReviewEvent[]; readIds: ReadonlySet<string> }) {
  const { actors, data, sessions, actorId, rooms, readIds } = input
  const names = new Map(actors.map(actor => [actor.id, actor.displayName]))
  const reqs = new Map(data.requirements.map(req => [req.id, req]))
  const frozen = new Set(data.versions.filter(v => v.state === 'released').map(v => v.id))
  const conversations = latestSessions(sessions)
  const records = handoffHistory(data)
  const events = new Map(input.history.map(event => [event.id, event]))
  const active = new Set<string>()
  const activeGateKeys = new Set<string>()
  for (const event of deriveReviewEvents(input)) {
    if (event.kind !== 'result') active.add(event.id)
    if (event.kind === 'gate' && event.sessionId && event.messageId) {
      activeGateKeys.add(`${event.sessionId}:${event.requirementId}:${event.messageId}`)
    }
    if (!events.has(event.id)) events.set(event.id, event)
  }
  const rows: InboxItem[] = []
  for (const event of events.values()) {
    const { id, kind, requirementId, createdAt } = event
    const req = reqs.get(requirementId)
    if (!req) continue
    // Deduplicate stale historical gate rows sharing an active gate's session/requirement/message.
    if (kind === 'gate' && !active.has(id) && !event.outcome && event.sessionId && event.messageId
      && activeGateKeys.has(`${event.sessionId}:${requirementId}:${event.messageId}`)) {
      continue
    }
    // A decision receipt can arrive before its updated session or workspace snapshot.
    // A closed assignment must never queue a new desktop notification in that interval.
    const pending = active.has(id) && !event.outcome
    let author = names.get(event.actorId ?? 0)
    let excerpt: string | undefined
    let title = req.key + ' · ' + req.title
    let target: InboxItem['target']
    let resolved: { outcome?: ReviewEvent['outcome']; handled: boolean } | undefined
    if (kind === 'handoff') {
      const history = records.get(requirementId) ?? []
      const eventOrdinal = Number(id.split(':').at(-1))
      const origin = handoffOrigin({ requirementId, revision: event.revision, eventOrdinal }, history)
      if (!origin || !event.revision) continue
      title += ' · ' + t('第 {0} 版', event.revision)
      if (event.status !== 'stale') author = origin.actorName || author
      excerpt = origin.reason || origin.summary
      target = { kind: 'handoff', requirementId, revision: event.revision, eventAt: origin.createdAt, eventOrdinal }
      if (!pending && !event.outcome) resolved = handoffResolution(event, history, origin, actorId)
    } else {
      const session = conversations.get(event.sessionId ?? '')
      if (!session || session.requirementId !== requirementId || !event.messageId) continue
      const room = rooms?.[session.id]
      if (room && !room.isMember) continue
      const card = session.messages.find(m => m.id === event.messageId)
      if (!card && !pending) continue
      const assignmentId = kind === 'gate' ? id.slice(('gate:' + session.id + ':' + event.messageId + ':').length) : undefined
      const source = assignmentId && assignmentId !== card?.id ? session.messages.find(m => m.id === assignmentId) : card
      target = { kind: 'gate', sessionId: session.id, messageId: !pending && source ? source.id : event.messageId, assignmentId }
      title = session.requirementKey + ' · ' + session.name
      author = names.get(source?.actorId ?? 0) ?? author
      excerpt = card?.text || (pending ? session.gate?.reason : undefined)
      if (source && !pending && !event.outcome && kind === 'gate') resolved = gateResolution(event, session, source, actorId)
    }
    const outcome = event.outcome ?? resolved?.outcome
    const status = pending ? pendingLabel(event) : kind === 'result' ? undefined
      : req.state === 'canceled' ? t('已取消') : frozen.has(req.versionId) && !outcome ? t('已冻结')
        : historyLabel(outcome)
    rows.push({
      id, source: 'review', target, title, author, excerpt, action: action(event), status, createdAt, pending,
      unread: !event.readAt && !resolved?.handled && !readIds.has(id),
      desktop: pending ? 'tasks' : kind === 'result' ? 'results' : undefined,
    })
  }
  return rows
}
