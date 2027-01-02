import type { TeamActor } from '@/lib/cloud/types'
import type { Room } from '@/lib/collab/room-model'
import type { CollabSession } from '@/lib/collab/types'
import { priorityRank, requirementStateLabel } from '@/lib/constants'
import { t } from '@/lib/i18n'
import type { Requirement, Version, Workspace } from '@/lib/mygo'
import { pendingForMember } from '@/lib/inbox/model-pending'
import type { handoffTasks } from '@/lib/planning/handoff-tasks'

export type WorkTab = 'all' | 'pending' | 'active' | 'following'
export type BadgeTone = 'danger' | 'warning' | 'accent' | 'neutral' | 'success'
export type HandoffTaskEntry = ReturnType<typeof handoffTasks>[number]

interface BaseWorkItem {
  id: string
  key: string
  title: string
  badge: string
  badgeTone: BadgeTone
  secondaryTag?: string
  metaRight: string
  searchText: string
  requirement?: Requirement
  version?: Version
  tabs: WorkTab[]
}

export interface CollabGateWorkItem extends BaseWorkItem {
  kind: 'collab_gate'
  session: CollabSession
}

export interface HandoffWorkItem extends BaseWorkItem {
  kind: 'handoff'
  task: HandoffTaskEntry
  requirement: Requirement
}

export interface RequirementWorkItem extends BaseWorkItem {
  kind: 'requirement'
  requirement: Requirement
}

export type WorkItem = CollabGateWorkItem | HandoffWorkItem | RequirementWorkItem

export interface WorkModel {
  items: WorkItem[]
  counts: Record<WorkTab, number>
  latestSessionByReqId: Map<number, CollabSession>
}

const STATE_ORDER: Record<string, number> = {
  in_progress: 0, in_review: 1, testing: 2, todo: 3, backlog: 4,
}

export function shortDate(iso?: string): string {
  return iso && iso.length >= 10 ? iso.slice(5).replace('-', '/') : ''
}

export function formatWaitDuration(iso?: string): string {
  if (!iso) return t('刚刚')
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms) || ms < 60_000) return t('刚刚')
  const mins = Math.max(1, Math.floor(ms / 60_000))
  if (mins < 60) return t('已等待 {0} 分钟', mins)
  return t('已等待 {0} 小时', Math.floor(mins / 60))
}

export function gateBadge(kind?: string): { label: string; tone: BadgeTone } {
  if (kind === 'acceptance') return { label: t('验收审批'), tone: 'warning' }
  if (kind === 'redteam') return { label: t('风险评审'), tone: 'danger' }
  return { label: t('协作确认'), tone: 'accent' }
}

export function handoffBadge(state: HandoffTaskEntry['state']): { label: string; tone: BadgeTone } {
  if (state === 'product') return { label: t('交接确认'), tone: 'accent' }
  if (state === 'confirmed') return { label: t('交接就绪'), tone: 'success' }
  if (state === 'returned') return { label: t('退回待补'), tone: 'warning' }
  if (state === 'stale') return { label: t('变更待核'), tone: 'warning' }
  return { label: t('待转交'), tone: 'warning' }
}

export function reqStateTone(state: string): BadgeTone {
  if (state === 'in_progress') return 'accent'
  if (state === 'in_review' || state === 'testing') return 'warning'
  if (state === 'done') return 'success'
  return 'neutral'
}

export function collabStatusMeta(status: CollabSession['status']): { label: string; tone: BadgeTone } {
  if (status === 'blocked') return { label: t('待确认处理'), tone: 'warning' }
  if (status === 'running') return { label: t('编排运行中'), tone: 'accent' }
  if (status === 'completed') return { label: t('已完成'), tone: 'success' }
  return { label: t('执行中断'), tone: 'danger' }
}

export function nextRequirementAction(state: string): { label: string; nextState: string } | null {
  if (state === 'backlog' || state === 'todo') return { label: t('开始开发'), nextState: 'in_progress' }
  if (state === 'in_progress') return { label: t('提交评审'), nextState: 'in_review' }
  if (state === 'in_review') return { label: t('转入测试'), nextState: 'testing' }
  if (state === 'testing') return { label: t('标记已完成'), nextState: 'done' }
  return null
}

export function parseAcceptanceLines(raw?: string): { text: string; checked: boolean }[] {
  if (!raw?.trim()) return []
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const checked = /^[-*•]?\s*\[[xX]\]\s*/.test(line)
      const cleaned = line
        .replace(/^[-*•]\s*/, '')
        .replace(/^\[[ xX]\]\s*/, '')
        .replace(/^\d+[.)、]\s*/, '')
        .trim()
      return { text: cleaned || line, checked }
    })
}

function buildSearchText(parts: (string | undefined)[], req?: Requirement): string {
  const branches = (req?.projects ?? []).flatMap(d => [d.projectName, d.branch, d.baseBranch])
  return [...parts, ...branches].filter(Boolean).join(' ').toLowerCase()
}

export function buildWorkModel({
  data,
  actors,
  myActor,
  sessions,
  cloud = false,
  rooms,
}: {
  data: Workspace
  actors: TeamActor[]
  myActor?: TeamActor
  sessions: CollabSession[]
  cloud?: boolean
  rooms?: Record<string, Room>
}): WorkModel {
  const latestSessionByReqId = new Map<number, CollabSession>()
  for (const s of sessions) {
    if (!s.requirementId) continue
    const prev = latestSessionByReqId.get(s.requirementId)
    if (!prev || (s.updatedAt || '') > (prev.updatedAt || '')) {
      latestSessionByReqId.set(s.requirementId, s)
    }
  }

  if (!myActor?.enabled || myActor.kind !== 'human' || (cloud && !myActor.userId)) {
    return { items: [], counts: { all: 0, pending: 0, active: 0, following: 0 }, latestSessionByReqId }
  }

  const reqById = new Map(data.requirements.map(r => [r.id, r]))
  const verById = new Map(data.versions.map(v => [v.id, v]))
  const items: WorkItem[] = []
  // Track requirements claimed by higher-priority pending buckets so each CORE-xxx appears at most once.
  const claimedReqIds = new Set<number>()

  const { gates, handoffs } = pendingForMember({ data, actors, actorId: myActor.id, cloud, sessions, rooms })
  for (const session of gates) {
    const req = reqById.get(session.requirementId)
    if (req?.id) claimedReqIds.add(req.id)
    const ver = req ? verById.get(req.versionId) : undefined
    const badge = gateBadge(session.gate?.kind)
    items.push({
      kind: 'collab_gate',
      id: `gate:${session.id}`,
      key: session.requirementKey || req?.key || session.id,
      title: req?.title || session.name || session.requirementKey,
      badge: badge.label,
      badgeTone: badge.tone,
      metaRight: formatWaitDuration(session.updatedAt),
      searchText: buildSearchText([session.requirementKey, req?.title, session.name, session.gate?.reason, badge.label, ver?.name], req),
      session,
      requirement: req,
      version: ver,
      tabs: ['all', 'pending'],
    })
  }

  if (data.planning) {
    for (const task of handoffs) {
      claimedReqIds.add(task.item.id)
      const ver = verById.get(task.item.versionId)
      const badge = handoffBadge(task.state)
      items.push({
        kind: 'handoff',
        id: `handoff:${task.item.id}`,
        key: task.item.key,
        title: task.item.title,
        badge: badge.label,
        badgeTone: badge.tone,
        metaRight: t('第 {0} 版', task.round.revision),
        searchText: buildSearchText([task.item.key, task.item.title, badge.label, task.round.summary, task.round.reason, ver?.name], task.item),
        task,
        requirement: task.item,
        version: ver,
        tabs: ['all', 'pending'],
      })
    }
  }

  const openReqs = data.requirements
    .filter(r => {
      if (claimedReqIds.has(r.id)) return false
      if (r.state === 'done' || r.state === 'canceled') return false
      const byAssignee = r.assigneeActorId === myActor.id
        || (!r.assigneeActorId && !r.engineerId && r.assignee === myActor.displayName)
      return byAssignee || r.engineerId === myActor.id || r.productActorId === myActor.id
    })
    .sort((a, b) => {
      const sDiff = (STATE_ORDER[a.state] ?? 5) - (STATE_ORDER[b.state] ?? 5)
      return sDiff !== 0 ? sDiff : priorityRank(a.priority) - priorityRank(b.priority)
    })

  for (const req of openReqs) {
    const ver = verById.get(req.versionId)
    const isExecutor = req.assigneeActorId === myActor.id
      || req.engineerId === myActor.id
      || (!req.assigneeActorId && !req.engineerId && req.assignee === myActor.displayName)
    const isProductFollower = req.productActorId === myActor.id && !isExecutor
    const tabs: WorkTab[] = ['all']
    if (isExecutor && (req.state === 'in_progress' || req.state === 'todo' || req.state === 'backlog')) {
      tabs.push('active')
    }
    if (isProductFollower || (isExecutor && (req.state === 'in_review' || req.state === 'testing'))) {
      tabs.push('following')
    }
    const stateLabel = requirementStateLabel(req.state)
    const badge = isProductFollower ? t('跟进验收') : stateLabel
    const badgeTone: BadgeTone = isProductFollower ? 'warning' : reqStateTone(req.state)
    items.push({
      kind: 'requirement',
      id: `req:${req.id}`,
      key: req.key,
      title: req.title,
      badge,
      badgeTone,
      secondaryTag: isProductFollower ? t('产品跟进') : undefined,
      metaRight: shortDate(req.plannedDate) || ver?.name || '',
      searchText: buildSearchText([req.key, req.title, badge, stateLabel, ver?.name], req),
      requirement: req,
      version: ver,
      tabs,
    })
  }

  const counts: Record<WorkTab, number> = { all: items.length, pending: 0, active: 0, following: 0 }
  for (const item of items) {
    if (item.tabs.includes('pending')) counts.pending += 1
    if (item.tabs.includes('active')) counts.active += 1
    if (item.tabs.includes('following')) counts.following += 1
  }
  return { items, counts, latestSessionByReqId }
}
