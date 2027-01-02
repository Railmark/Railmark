import type { TeamActor } from '../cloud/types'
import type { Room } from '../collab/room-model'
import type { CollabMessage, CollabSession } from '../collab/types'
import { requirementStateLabel } from '../constants'
import { appLocale, t } from '../i18n'
import type { Requirement, Version, Workspace } from '../mygo'
import type { Handoff } from '../planning/types'
import { handoffOrigin } from './model-review'
import type { InboxItem } from './types'

export type InboxTone = 'danger' | 'warning' | 'accent' | 'success' | 'neutral'

export interface InboxDeliveryContext {
  projectId: number
  directoryId: number
  projectName: string
  branch: string
  baseBranch: string
}

export interface InboxDetailEntry {
  label: string
  value?: string
  tone?: InboxTone
}

export interface InboxContext {
  kind: InboxItem['target']['kind']
  key?: string
  headline: string
  sessionName?: string
  stageTitle?: string
  stageProgress?: string
  authorActor?: TeamActor
  authorName: string
  badgeLabel: string
  badgeTone: InboxTone
  bodyText?: string
  options?: string[]
  docSummary?: { title: string; summary: string }
  detailHeading?: string
  detailItems?: InboxDetailEntry[]
  version?: Version
  requirement?: Requirement
  requirementStateLabel?: string
  session?: CollabSession
  handoff?: Handoff
  deliveries: InboxDeliveryContext[]
  relativeTime: string
  absoluteTime: string
}

export interface InboxContextSource {
  data?: Workspace | null
  actors: TeamActor[]
  sessions: CollabSession[]
  rooms?: Record<string, Room>
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diffMs = Math.max(0, nowMs - ts)
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return t('刚刚')
  if (mins < 60) return t('{0} 分钟前', mins)
  const hours = Math.floor(mins / 60)
  if (hours < 24) return t('{0} 小时前', hours)
  const days = Math.floor(hours / 24)
  if (days < 30) return t('{0} 天前', days)
  return new Date(ts).toLocaleDateString(appLocale, { month: 'numeric', day: 'numeric' })
}

export function formatAbsoluteTime(iso: string): string {
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return iso
  return new Date(ts).toLocaleString(appLocale)
}

export function resolveStatusTone(item: InboxItem): InboxTone {
  const label = item.status || item.action
  if (item.pending) {
    if (/风险|redteam/i.test(label)) return 'danger'
    if (/审批|验收|退回|补充|重新提交/.test(label)) return 'warning'
    return 'accent'
  }
  if (/失败|退回|拒绝|取消/.test(label)) return 'danger'
  if (/通过|完成|确认/.test(label)) return 'success'
  if (/暂停|冻结|转交|失效/.test(label)) return 'neutral'
  return item.source === 'mentions' ? 'accent' : 'neutral'
}

function findAuthorActor(
  item: InboxItem,
  actors: TeamActor[],
  actorId?: number,
): TeamActor | undefined {
  if (actorId) {
    const byId = actors.find(actor => actor.id === actorId)
    if (byId) return byId
  }
  if (item.author) {
    return actors.find(actor => actor.displayName === item.author)
  }
  return undefined
}

function mapDeliveries(req?: Requirement, data?: Workspace | null): InboxDeliveryContext[] {
  if (!req?.projects?.length) return []
  const projectMap = new Map((data?.projects ?? []).map(p => [p.id, p]))
  return req.projects.map(d => ({
    projectId: d.projectId,
    directoryId: d.directoryId,
    projectName: d.projectName,
    branch: d.branch || projectMap.get(d.projectId)?.defaultBaseBranch || d.baseBranch || 'main',
    baseBranch: d.baseBranch || projectMap.get(d.projectId)?.defaultBaseBranch || 'main',
  }))
}

function latestMessage(session: CollabSession, messageId: string): CollabMessage | undefined {
  return session.messages.find(m => m.id === messageId)
}

export function resolveInboxContext(
  item: InboxItem,
  { data, actors, sessions, rooms }: InboxContextSource,
): InboxContext {
  const reqs = new Map((data?.requirements ?? []).map(req => [req.id, req]))
  const versions = new Map((data?.versions ?? []).map(v => [v.id, v]))
  const target = item.target
  const badgeLabel = item.status || item.action
  const badgeTone = resolveStatusTone(item)
  const relativeTime = formatRelativeTime(item.createdAt)
  const absoluteTime = formatAbsoluteTime(item.createdAt)

  if (target.kind !== 'handoff' && target.kind !== 'comment') {
    const session = sessions.find(s => s.id === target.sessionId)
    const req = session ? reqs.get(session.requirementId) : undefined
    const version = req ? versions.get(req.versionId) : undefined
    const message = session ? latestMessage(session, target.messageId) : undefined
    const roomMessage = rooms?.[target.sessionId]?.messages?.find(m => m.id === target.messageId)
    const authorActor = findAuthorActor(item, actors, roomMessage?.actorId ?? message?.actorId)
    const stage = session?.stages?.[session.stageIndex]
    const stageProgress = session?.stages?.length
      ? `${Math.min(session.stageIndex + 1, session.stages.length)}/${session.stages.length}`
      : undefined
    const lastDoc = session?.docs?.at(-1)
    const docSummary = lastDoc?.title || lastDoc?.summary
      ? { title: lastDoc.title || t('交付文档'), summary: lastDoc.summary || '' }
      : undefined
    const options = message?.options?.length ? message.options : undefined
    const detailItems: InboxDetailEntry[] = []
    if (session?.gate?.reason && session.gate.reason !== (message?.text || item.excerpt)) {
      detailItems.push({ label: t('阻塞原因'), value: session.gate.reason, tone: 'warning' })
    }
    return {
      kind: target.kind,
      key: session?.requirementKey || req?.key,
      headline: req?.title || session?.name || item.title,
      sessionName: session?.name,
      stageTitle: stage?.title,
      stageProgress,
      authorActor,
      authorName: authorActor?.displayName || item.author || t('协作系统'),
      badgeLabel,
      badgeTone,
      bodyText: roomMessage?.text || message?.text || item.excerpt || session?.gate?.reason,
      options,
      docSummary,
      detailHeading: detailItems.length ? t('待处理上下文') : undefined,
      detailItems: detailItems.length ? detailItems : undefined,
      version,
      requirement: req,
      requirementStateLabel: req ? requirementStateLabel(req.state) : undefined,
      session,
      deliveries: mapDeliveries(req, data),
      relativeTime,
      absoluteTime,
    }
  }

  if (target.kind === 'handoff') {
    const req = reqs.get(target.requirementId)
    const version = req ? versions.get(req.versionId) : undefined
    const handoffs = data?.planning?.handoffs ?? []
    const handoff = handoffOrigin(target, handoffs)
    const authorActor = findAuthorActor(item, actors, handoff?.actorId)
    const detailItems: InboxDetailEntry[] = (handoff?.questions ?? []).map(q => ({
      label: q.question,
      value: q.answer?.trim() || t('待补充回复'),
      tone: q.answer?.trim() ? 'success' : 'warning',
    }))
    return {
      kind: 'handoff',
      key: req?.key,
      headline: req?.title || item.title,
      authorActor,
      authorName: authorActor?.displayName || handoff?.actorName || item.author || t('团队成员'),
      badgeLabel,
      badgeTone,
      bodyText: handoff?.reason || handoff?.summary || item.excerpt,
      detailHeading: detailItems.length ? t('待确认问题') : undefined,
      detailItems: detailItems.length ? detailItems : undefined,
      version,
      requirement: req,
      requirementStateLabel: req ? requirementStateLabel(req.state) : undefined,
      handoff,
      deliveries: mapDeliveries(req, data),
      relativeTime,
      absoluteTime,
    }
  }

  const req = reqs.get(target.requirementId)
  const version = req ? versions.get(req.versionId) : undefined
  const authorActor = findAuthorActor(item, actors)
  return {
    kind: 'comment',
    key: req?.key,
    headline: req?.title || item.title,
    authorActor,
    authorName: authorActor?.displayName || item.author || t('团队成员'),
    badgeLabel,
    badgeTone,
    bodyText: item.excerpt,
    version,
    requirement: req,
    requirementStateLabel: req ? requirementStateLabel(req.state) : undefined,
    deliveries: mapDeliveries(req, data),
    relativeTime,
    absoluteTime,
  }
}
