import { describe, expect, it } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'
import { resolveInboxContext } from '@/lib/inbox/context'
import { gateResolution } from '@/lib/inbox/model-review'
import { reviewItems } from '@/lib/inbox/model-review-items'
import type { InboxItem, ReviewEvent } from '@/lib/inbox/types'
import type { Workspace } from '@/lib/mygo'
import { encodeHandoffSource } from '@/lib/planning/handoff'
import type { Handoff } from '@/lib/planning/types'

const at = '2026-12-26T10:00:00.000Z'
const actors: TeamActor[] = [
  { id: 1, teamId: 1, userId: 'u1', displayName: '林产品', kind: 'human', enabled: true },
  { id: 2, teamId: 1, userId: undefined, displayName: 'CodeBot', kind: 'bot', enabled: true },
]

const req = {
  id: 101, key: 'CORE-102', title: '统一网关熔断策略', state: 'in_review', versionId: 1,
  assigneeActorId: 1, engineerId: 1, implementation: '', scope: '', acceptance: '',
  projects: [{ directoryId: 10, projectId: 5, projectName: 'railmark-api', branch: 'feat/circuit-breaker', baseBranch: 'main' }],
}

const msgGate: CollabMessage = {
  id: 'gate-new', actorId: 2, stageIndex: 1, type: 'question',
  text: '请确认熔断阈值是否按 P99 生效？', options: ['按 P99', '按错误率'], createdAt: at,
}
const msgOld: CollabMessage = {
  id: 'gate-old', actorId: 2, stageIndex: 1, type: 'summary',
  text: '历史检查记录', createdAt: '2026-12-26T09:00:00.000Z',
}

const session: CollabSession = {
  id: 'sess-1', requirementId: 101, requirementKey: 'CORE-102', name: '网关方案评审',
  workflowId: 1, creatorActorId: 1,
  stages: [
    { id: 's0', actorId: 2, title: '设计', slot: 'design' },
    { id: 's1', actorId: 2, title: '验收', slot: 'acceptance', approverId: 1 },
  ],
  stageIndex: 1, status: 'blocked',
  gate: { id: 'gate-new', kind: 'acceptance', ownerActorId: 1, reason: '等待阈值确认' },
  messages: [msgOld, msgGate],
  docs: [{ id: 'd1', title: '熔断规范 v2', summary: '包含降级兜底方案', body: '', createdAt: at }],
  comments: [], assets: [], updatedAt: at, revision: 2,
} as unknown as CollabSession

const handoff: Handoff = {
  requirementId: 101, revision: 2, actorId: 1, actorName: '林产品',
  productActorId: 1, engineerId: 1,
  snapshot: encodeHandoffSource({ ...req, children: [] } as never),
  status: 'product', action: 'submit', summary: '请核对熔断边界条件',
  reason: '上线前最终确认', createdAt: at,
  questions: [{ id: 'q1', revision: 1, question: '超时重试几次？', suggestion: '', impact: '', required: true, answer: '' }],
  local: false,
}

const data = {
  requirements: [req],
  versions: [{ id: 1, name: 'v2.4', state: 'open' }],
  projects: [{ id: 5, name: 'railmark-api', defaultBaseBranch: 'main' }],
  planning: { handoffs: [handoff] },
} as unknown as Workspace

describe('gateResolution and reviewItems hardening', () => {
  it('does not misclassify an active blocked gate as completed when assignment IDs diverge', () => {
    const blockedNoBreak: CollabSession = { ...session, messages: [msgOld] }
    const staleEvent: ReviewEvent = {
      id: 'gate:sess-1:gate-old:gate-old', kind: 'gate', requirementId: 101,
      sessionId: 'sess-1', messageId: 'gate-old', createdAt: at,
    }
    expect(gateResolution(staleEvent, blockedNoBreak, msgOld, 1)).toBeUndefined()
  })

  it('marks an earlier gate as superseded when a newer question card breaks the scan while still blocked', () => {
    const staleEvent: ReviewEvent = {
      id: 'gate:sess-1:gate-old:gate-old', kind: 'gate', requirementId: 101,
      sessionId: 'sess-1', messageId: 'gate-old', createdAt: at,
    }
    expect(gateResolution(staleEvent, session, msgOld, 1)).toEqual({ outcome: 'superseded', handled: false })
  })

  it('deduplicates stale historical gate rows sharing an active gate messageId without outcome', () => {
    const duplicate: ReviewEvent = {
      id: 'gate:sess-1:gate-new:stale-assign', kind: 'gate', requirementId: 101,
      sessionId: 'sess-1', messageId: 'gate-new', createdAt: at,
    }
    const rows = reviewItems({
      data, actors, actorId: 1, cloud: false, sessions: [session], history: [duplicate], readIds: new Set(),
    })
    const gateRows = rows.filter(r => r.target.kind === 'gate')
    expect(gateRows).toHaveLength(1)
    expect(gateRows[0].pending).toBe(true)
  })
})

describe('resolveInboxContext', () => {
  it('resolves gate context with stage progress, options, doc summary, version and branches', () => {
    const item: InboxItem = {
      id: 'gate:sess-1:gate-new:gate-new', source: 'review',
      target: { kind: 'gate', sessionId: 'sess-1', messageId: 'gate-new' },
      createdAt: at, title: 'CORE-102 · 网关方案评审', action: '验收审批',
      status: '待我确认', unread: true, pending: true,
    }
    const ctx = resolveInboxContext(item, { data, actors, sessions: [session] })
    expect(ctx.key).toBe('CORE-102')
    expect(ctx.headline).toBe('统一网关熔断策略')
    expect(ctx.stageTitle).toBe('验收')
    expect(ctx.stageProgress).toBe('2/2')
    expect(ctx.options).toEqual(['按 P99', '按错误率'])
    expect(ctx.docSummary?.title).toBe('熔断规范 v2')
    expect(ctx.version?.name).toBe('v2.4')
    expect(ctx.deliveries[0].branch).toBe('feat/circuit-breaker')
    expect(ctx.authorActor?.kind).toBe('bot')
  })

  it('resolves handoff questions and comment summary honestly', () => {
    const handoffItem: InboxItem = {
      id: 'handoff:101:2:product:1', source: 'review',
      target: { kind: 'handoff', requirementId: 101, revision: 2, eventOrdinal: 1 },
      createdAt: at, title: 'CORE-102 · 统一网关熔断策略', action: '提请交接确认',
      unread: true, pending: true,
    }
    const hCtx = resolveInboxContext(handoffItem, { data, actors, sessions: [] })
    expect(hCtx.bodyText).toBe('上线前最终确认')
    expect(hCtx.detailItems).toEqual([{ label: '超时重试几次？', value: '待补充回复', tone: 'warning' }])

    const commentItem: InboxItem = {
      id: 'comment:c1', source: 'mentions',
      target: { kind: 'comment', requirementId: 101, commentId: 'c1' },
      createdAt: at, title: 'CORE-102 · 统一网关熔断策略', action: '提到了你',
      author: '林产品', excerpt: '这里需要补充压测数据', unread: true, pending: false,
    }
    const cCtx = resolveInboxContext(commentItem, { data, actors, sessions: [] })
    expect(cCtx.kind).toBe('comment')
    expect(cCtx.bodyText).toBe('这里需要补充压测数据')
    expect(cCtx.detailItems).toBeUndefined()
  })
})
