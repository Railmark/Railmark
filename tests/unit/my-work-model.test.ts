import { describe, expect, it } from 'vitest'
import { buildWorkModel } from '@/components/workspace/team/my-work-model'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'
import type { Workspace } from '@/lib/mygo'
import { encodeHandoffSource } from '@/lib/planning/handoff'

const actor: TeamActor = {
  id: 1, teamId: 1, userId: 'local-owner', displayName: '林研发', kind: 'human', enabled: true,
}

describe('buildWorkModel deduplication and title consistency', () => {
  it('lists each CORE-xxx requirement at most once and unifies main title to req.title', () => {
    const req102 = {
      id: 102, key: 'CORE-102', title: '支付回调幂等重构', state: 'in_progress',
      priority: 'high', versionId: 1, assigneeActorId: 1, engineerId: 1, productActorId: 1, projects: [],
    }
    const req103 = {
      id: 103, key: 'CORE-103', title: '导出报表分页优化', state: 'todo',
      priority: 'medium', versionId: 1, assigneeActorId: 1, engineerId: 1, productActorId: 1, projects: [],
    }
    const data = {
      requirements: [req102, req103],
      versions: [{ id: 1, name: 'v2.4', state: 'open' }],
      projects: [],
      planning: {
        revision: 1, lines: [], goals: [], assignments: [],
        handoffs: [{
          requirementId: 103, revision: 1, actorId: 1, actorName: '林研发',
          productActorId: 1, engineerId: 1,
          snapshot: encodeHandoffSource({ ...req103, children: [] } as never),
          status: 'confirmed', action: 'confirm', summary: '已确认', reason: '',
          createdAt: '2026-12-26T10:00:00Z', questions: [], local: false,
        }],
      },
    } as unknown as Workspace

    const gateSession = {
      id: 'sess-102', requirementId: 102, requirementKey: 'CORE-102', name: '回调幂等最终验收会',
      workflowId: 1, stages: [{ id: 's1', title: '验收', actorId: 1, slot: 'acceptance' }],
      stageIndex: 0, status: 'blocked',
      gate: { id: 'g-102', kind: 'acceptance', ownerActorId: 1, reason: '请核对幂等键设计' },
      messages: [], docs: [], comments: [], assets: [],
      updatedAt: '2026-12-26T10:05:00Z', revision: 1,
    } as unknown as CollabSession

    const model = buildWorkModel({ data, actors: [actor], myActor: actor, sessions: [gateSession] })
    expect(model.items.map(item => item.key)).toEqual(['CORE-102', 'CORE-103'])
    expect(model.items[0].kind).toBe('collab_gate')
    expect(model.items[0].title).toBe('支付回调幂等重构')
    expect(model.items[0].searchText).toContain('回调幂等最终验收会')
    expect(model.items[1].kind).toBe('handoff')
    expect(model.items[1].title).toBe('导出报表分页优化')
    expect(model.counts.all).toBe(2)
    expect(model.counts.pending).toBe(2)
    expect(model.counts.active).toBe(0)
  })
})
