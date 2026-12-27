import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newSession, previewFlow } from '@/lib/collab/plan'
import { saveGuestBots, saveInvites } from '@/lib/collab/settings'
import { guestBots } from '@/lib/collab/guest-consult'
import { localRoom, roomView } from '@/lib/collab/room-model'
import { assignmentDefaults, assignmentKey, eligibleHumans, saveAssignment } from '@/lib/collab/node-assignments'
import { assess } from '@/lib/orchestration/risk'
import { memberDuties } from '@/lib/collab/participants'
import { compileFlow } from '@/lib/collab/flow-plan'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'

const actors: TeamActor[] = [
  { id: 1, teamId: 1, enabled: true, kind: 'human', displayName: '产品', userId: 'local-owner' },
  { id: 2, teamId: 1, enabled: true, kind: 'bot', displayName: '需求主持', botConfig: { slotKey: 'clarifier' } },
  { id: 3, teamId: 1, enabled: true, kind: 'bot', displayName: '临时专家', botEngine: 'grok' },
]
const flow: TeamWorkflow = {
  id: 4, teamId: 1, name: '澄清', isDefault: true, enabled: true, description: '',
  nodes: [
    { id: 'trigger', position: { x: 0, y: 0 }, data: { kind: 'trigger', title: '启动' } },
    { id: 'clarify', position: { x: 0, y: 1 }, data: { kind: 'bot', title: '澄清', botActorId: 2 } },
  ],
  edges: [{ id: 'edge', source: 'trigger', target: 'clarify' }],
}
const req: Requirement = {
  id: 8, title: '需求', key: 'RM-8', productActorId: 1, projects: [], versionId: 1, parentId: 0,
  category: '', direction: '', state: 'todo', priority: 'normal', assignee: '', labels: [], sortOrder: 0,
  squadId: 0, workflowId: 4, background: '', implementation: '', acceptance: '', scope: '', sourceUrl: '',
  updatedAt: '', latestLog: '',
}
vi.mock('@/lib/cloud/team-store', () => ({
  useTeamStore: { getState: () => ({
    actors, activeTeamId: 1, teams: [{ id: 1, source: 'local' }], workflows: [flow], squads: [],
  }) },
}))
vi.mock('@/lib/cloud/scope', () => ({ generation: () => 1, scopeKey: () => 'a' }))
vi.mock('@/lib/cloud/runtime', () => ({ isDesktopRuntime: () => false }))
vi.mock('@/lib/cloud/workflow-record-repository', () => ({}))
vi.mock('@/lib/orchestration/journal', () => ({ openJournal: () => ({ current: () => ({ policy: {} }) }) }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: {} }))
vi.mock('@/components/workspace/requirement/use-workflow-record', () => ({ workflowStorageKeys: () => ({ storage: 'req' }) }))
vi.mock('@/lib/bot-assist-client', () => ({}))
beforeEach(() => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('更改任一开关使旧预览失效，原有群保留创建时的权限', async () => {
  const original = await newSession(req, flow, '旧群')
  const before = (await previewFlow(req, flow)).workflowSnapshot
  expect(before).toEqual(original.workflowSnapshot)
  expect(before).toMatchObject({ allowInvites: true, allowGuestBots: true })
  saveInvites(flow.id, false)
  const invited = (await newSession(req, flow, '新群')).workflowSnapshot!
  expect(invited.version).not.toBe(before.version)
  expect(invited).toMatchObject({ allowInvites: false, allowGuestBots: true })
  saveGuestBots(flow.id, false)
  const disabled = await newSession(req, flow, '关闭临时咨询')
  expect(disabled.workflowSnapshot?.version).not.toBe(invited.version)
  expect(disabled.workflowSnapshot).toMatchObject({ allowInvites: false, allowGuestBots: false })
  const room = roomView(localRoom(original, actors, 1), 1)
  expect(guestBots(original, actors, 1, room)).toEqual([actors[2]])
  expect(guestBots(disabled, actors, 1, room)).toEqual([])
  saveInvites(flow.id, true)
  saveGuestBots(flow.id, true)
  expect((await previewFlow(req, flow)).workflowSnapshot.version).toBe(before.version)
})

it('同一节点的独立审批人写入新快照，恢复默认后不影响已启动群', async () => {
  const key = assignmentKey('a', flow.id, 'clarify')
  const before = await previewFlow(req, flow)
  saveAssignment(key, { approverId: 1 })
  const original = await newSession(req, flow, '新群')
  expect(original.workflowSnapshot?.version).not.toBe(before.workflowSnapshot.version)
  expect(original.stages[0]).toMatchObject({ actorId: 2, approverId: 1 })
  expect(memberDuties(original, 1)).toEqual([
    { index: 0, title: '澄清', approves: true, confirms: false },
    { index: 1, title: '人工确认需求', approves: false, confirms: true },
  ])
  expect(localRoom(original, actors, 1).memberIds).toEqual([1, 2])
  saveAssignment(key, {})
  expect((await previewFlow(req, flow)).workflowSnapshot.version).toBe(before.workflowSnapshot.version)
  expect(original.stages[0].approverId).toBe(1)
})

it('真人执行、审批、成员池与上层策略独立校验', async () => {
  const members: TeamActor[] = [...actors, { id: 4, teamId: 1, kind: 'human', enabled: true, displayName: '审核员', userId: 'user' }]
  const key = assignmentKey('a', flow.id, 'clarify')
  const people = () => eligibleHumans(members, 1, true, 1)
  const defaults = () => assignmentDefaults('a', flow, members, people(), assess(req))
  expect(() => saveAssignment(key, { actorId: 1, approverId: 1 })).toThrow('必须独立')
  saveAssignment(key, { actorId: 4, approverId: 1 })
  expect(eligibleHumans(members, 1, false, 1)).toEqual([members[0]])
  await expect(previewFlow(req, flow)).rejects.toThrow('无法在当前团队执行')
  expect(defaults).toThrow('须由 Bot')
  members[1] = { ...members[1], botConfig: {} }
  const ctx = { teamId: 1, actors: members, workflows: [flow], squads: [], requirement: { ...req, assigneeActorId: 1 } }
  const current = compileFlow(ctx, flow, 1, defaults())
  expect(current.stages.find(s => s.id === 'clarify')).toMatchObject({ actorId: 4, approverId: 1 })
  expect(current.stages.find(s => s.slot === 'freeze')?.actorId).toBe(1)
  expect(() => compileFlow(ctx, flow, 1, defaults(), { actorIds: [1, 2] })).toThrow('可用成员')
  const business = { bindings: { clarify: 2 }, approvals: { clarify: 4 } }
  expect(assignmentDefaults('a', flow, members, people(), assess(req), business)).toEqual(business)
  const override = { approvals: { clarify: 0 }, bindings: { clarify: 2 } }
  expect(assignmentDefaults('a', flow, members, people(), assess(req), {}, override)).toEqual({ approvals: {}, bindings: {} })
  expect(assignmentDefaults('b', flow, members, people(), assess(req))).toEqual({ approvals: {}, bindings: {} })
  expect(assignmentDefaults('a', { ...flow, id: 7 }, members, people(), assess(req))).toEqual({ approvals: {}, bindings: {} })
  members[3].enabled = false
  expect(defaults).toThrow('无法在当前团队执行')
  const conditional = structuredClone(flow)
  conditional.nodes[1].data.condition = 'critical'
  expect(assignmentDefaults('a', conditional, members, people(), assess(req))).toEqual({ approvals: {}, bindings: {} })
})
