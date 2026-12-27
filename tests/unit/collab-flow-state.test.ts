import { expect, it, vi } from 'vitest'
import { pendingState, stateAction } from '@/lib/collab/flow-state'
import { sourceChanged } from '@/lib/collab/documents'
import { compileFlow } from '@/lib/collab/flow-plan'
import { sha256Hex } from '@/lib/orchestration/hash'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import type { Requirement, Workspace } from '@/lib/mygo'

vi.mock('@/lib/collab/store', () => ({}))
vi.mock('@/lib/workspace-store', () => ({}))
vi.mock('@/lib/cloud/scope', () => ({}))
const member: TeamActor = { id: 1, teamId: 1, displayName: '甲', role: 'owner', enabled: true, kind: 'human' }
const bot: TeamActor = { id: 2, teamId: 1, displayName: '顾问', kind: 'bot', enabled: true, botRole: 'custom' }
const req = { id: 8, state: 'todo', revision: 3, projects: [], acceptance: '已确认', workflowId: 1, squadId: 0 } as unknown as Requirement
const data = { requirements: [req], versions: [], planning: { handoffs: [] } } as unknown as Workspace
const flow: TeamWorkflow = { id: 1, teamId: 1, enabled: true, isDefault: true, name: '专家会审', description: '',
  nodes: [{ id: 'start', position: { x: 0, y: 0 }, data: { title: '入口', kind: 'trigger', triggerState: 'todo' } },
    { id: 'bot', position: { x: 0, y: 0 }, data: { title: '顾问', kind: 'bot', botActorId: bot.id, onPassState: 'in_review' } }],
  edges: [{ id: 'first', source: 'start', target: 'bot' }] }
const ctx = { teamId: 1, actors: [member, bot], workflows: [flow], squads: [], cloud: false, requirement: req }
const optionalGates = { confirm: false, review: false }
const stage = compileFlow(ctx, flow, member.id, {}, { optionalGates })
const s: CollabSession = { ...stage, id: 's', name: '群', workflowId: 1, revision: 1, updatedAt: '', requirementId: 8,
  requirementKey: 'RM-8', stageIndex: 0, status: 'completed', docs: [], comments: [], assets: [],
  workflowSnapshot: { ...stage.workflowSnapshot, stateBinding: { state: 'todo', revision: 3 }, acceptanceHash: sha256Hex(req.acceptance) },
  messages: [{ id: 'm', type: 'summary', text: '完成', actorId: 2, stageIndex: 0, createdAt: '' }] }

it('默认保留门禁，仅无仓库顾问节点可选择省略隐式确认与验收', () => {
  expect(compileFlow(ctx, flow, 1).stages.map(node => node.slot)).toEqual(['freeze', 'custom', 'review'])
  expect(stage.stages.map(node => node.slot)).toEqual(['custom'])
  const withRepo = { ...ctx, requirement: { ...req, projects: [{}] as Requirement['projects'] } }
  expect(compileFlow(withRepo, flow, 1, {}, { optionalGates }).stages.map(node => node.slot)).toEqual(['freeze', 'custom', 'review'])
  expect(sourceChanged(s, { ...req, acceptance: '更新' })).toBe(true)
})

it('状态只取通过的节点，当前未过审批或已退回的结果不可应用', () => {
  expect(pendingState(s)?.state).toEqual('in_review')
  expect(pendingState({ ...s, status: 'blocked', stages: [{ ...s.stages[0], approverId: 1 }] })).toBeUndefined()
  const rejected = { ...s, messages: [...s.messages, { ...s.messages[0], id: 'return', type: 'human' as const, returnTo: 0 }] }
  expect(pendingState(rejected)).toBeUndefined()
  expect(stateAction(s, req, data, member, [s], false)?.revision).toBe(3)
  expect(stateAction(s, { ...req, revision: 4 }, data, member, [s], false)?.reason).toBe('需求版本已变化，请重新核对')
  expect(stateAction(s, req, data, { ...member, id: 4 }, [s], false)?.reason).toBe('请由需求负责人或管理员操作')
  expect(stateAction(s, req, data, member, [s, { ...s, id: 'other', status: 'running' }], false)?.reason).toBe('其他协作仍在进行')
  expect(stateAction(s, { ...req, state: 'in_review' }, data, member, [s], false)).toBeUndefined()
})

it('其他设备可继续使用共享状态回执，签署中禁止提前更新', () => {
  const next = { ...s, messages: [...s.messages, { ...s.messages[0], id: 'state', type: 'human' as const,
    stateApplication: { messageId: 'm', state: 'in_progress', revision: 4 } }] }
  const updated = { ...req, state: 'in_progress', revision: 4 }
  expect(stateAction(next, updated, data, member, [next], false)?.revision).toBe(4)
  const blocked = { ...next, status: 'blocked' as const, stageIndex: 1, stages: [...next.stages, { slot: 'review', title: '验收', actorId: 1 }] }
  const signed = { ...data, planning: { handoffs: [{ requirementId: req.id, status: 'confirmed' }] } } as unknown as Workspace
  expect(stateAction(blocked, updated, signed, member, [blocked], false)?.reason).toBe('交付或签署期间请等待协作完成')
})
