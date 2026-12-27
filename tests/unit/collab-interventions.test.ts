import { expect, it } from 'vitest'
import { assignmentTargets, fileInputs, intervene } from '@/lib/collab/interventions'
import { maxFileSize, metadata, previewAttachment } from '@/lib/collab/attachment'
import { mentionsOf, searchMessages } from '@/lib/collab/message-search'
import { groupNotices } from '@/lib/collab/settings-notices'
import { nodeInputs, nodeMessages } from '@/lib/collab/flow-inputs'
import { flowParticipant } from '@/lib/collab/participants'
import { pause, reply } from '@/lib/collab/relay'
import { applyLocal, localRoom, roomView } from '@/lib/collab/room-model'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamActor } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'

const req = { id: 9, projects: [], revision: 3, acceptance: '' } as unknown as Requirement
const actors: TeamActor[] = [1, 2, 3, 4, 5].map(id => ({
  id, teamId: 1, kind: id === 5 ? 'bot' : 'human', enabled: true, userId: String(id), displayName: String(id),
}))
const s: CollabSession = {
  id: 'room', name: '讨论', requirementId: 9, requirementKey: 'RM-9',
  creatorActorId: 1, workflowId: 1, status: 'running', stageIndex: 0, updatedAt: '',
  workflowSnapshot: { cloud: true, pool: [1, 2, 3, 4, 5] } as CollabSession['workflowSnapshot'],
  stages: [{ id: 'expert', inputs: [], title: '顾问', actorId: 2, slot: 'sre', approverId: 3 },
    { id: 'next', inputs: ['expert'], title: '复核', actorId: 5, slot: 'custom' }],
  messages: [], docs: [], comments: [], assets: [], revision: 2,
}
const initial = pause(s, 2, 2, 'question', '请提交结论')
function room(session: CollabSession, me: number) {
  const state = localRoom(session, actors, me)
  return roomView({ ...state, messages: [{ id: 'reply', seq: 2, actorId: 1, text: '重试两次',
    replyTo: initial.gate!.id, createdAt: '', mentions: [], kind: 'message', received: true }] }, me)
}

it('改派只更新当前职责和待办，旧执行人及旧审批人失去操作权', () => {
  const assigned = intervene(initial, actors, 2, room(initial, 2), req, { kind: 'assign', text: '交接', targetId: 4 })
  expect(assigned.gate?.ownerActorId).toBe(4)
  expect(assigned.workflowSnapshot).toEqual(initial.workflowSnapshot)
  expect(flowParticipant(assigned, 2)).toBe(false)
  expect(room(assigned, 4).memberIds).toEqual([1, 3, 4, 5])
  expect(() => reply(assigned, 2, '结论', undefined, false, actors, req)).toThrow()
  const approval = reply(assigned, 4, '结论', undefined, false, actors, req)
  expect(assignmentTargets(approval, actors, 3, room(approval, 3), req).map(a => a.id)).toEqual([1, 2])
  const moved = intervene(approval, actors, 3, room(approval, 3), req, { kind: 'assign', text: '交接', targetId: 1 })
  expect(() => reply(moved, 3, '通过', 'accept', false, actors, req)).toThrow()
  expect(reply(moved, 1, '通过', 'accept', false, actors, req).stageIndex).toBe(1)
})

it('临时确认恢复原门禁，引用和采纳进入真人节点的下游输入', () => {
  const adopted = intervene(initial, actors, 2, room(initial, 2), req, { kind: 'adopt', roomId: 'reply' })
  expect(() => intervene(adopted, actors, 2, room(adopted, 2), req, { kind: 'adopt', roomId: 'reply' })).toThrow()
  const pending = intervene(adopted, actors, 2, room(adopted, 2), req, { kind: 'request', roomId: 'reply', targetId: 1, text: '可否重试？' })
  const action = { kind: 'confirm' as const, requestId: pending.gate!.id, accepted: true, text: '只重试一次' }
  expect(() => intervene(pending, actors, 2, room(pending, 2), req, action)).toThrow()
  const restored = intervene(JSON.parse(JSON.stringify(pending)), actors, 1, room(pending, 1), req, action)
  expect(restored.gate).toEqual(initial.gate)
  expect(nodeMessages(restored)).toEqual(initial.messages)
  const result = reply(restored, 2, '结论', undefined, false, actors, req)
  const approved = reply(result, 3, '通过', 'accept', false, actors, req)
  expect(nodeInputs(approved, 1)[0]).toMatchObject({
    text: '结论', adoptedInputs: [
      { text: '重试两次', intervention: { authorId: 1, roomId: 'reply', seq: 2, requirementRevision: 3 } },
      { text: '只重试一次', request: { quotedText: '重试两次', text: '可否重试？', roomId: 'reply' } },
    ],
  })
})

it('拒绝临时邀请人、超出候选池或破坏交付签署链的改派', () => {
  const state = room(initial, 2)
  state.invitedIds = [4]
  expect(assignmentTargets(initial, actors, 2, state, req).map(a => a.id)).toEqual([1])
  const restricted = { ...initial, workflowSnapshot: { ...initial.workflowSnapshot!, pool: [2, 3] } }
  expect(assignmentTargets(restricted, actors, 2, state, req)).toEqual([])
  const delivery = { ...initial, stages: [initial.stages[0], { ...initial.stages[1], slot: 'coder' }] }
  expect(assignmentTargets(delivery, actors, 2, state, { ...req, projects: [{}] as Requirement['projects'] })).toEqual([])
})

it('附件正文只发往授权节点，撤回后停止分发', () => {
  const session = { ...s, stageIndex: 1 }
  const state = room(session, 1)
  state.messages = [{ ...state.messages[0], kind: 'file', text: 'notes.txt', attachment: { name: 'notes.txt', size: 4, format: 'txt' } }]
  const authorize = (text: string) => intervene(session, actors, 1, state, req, { kind: 'grant', roomId: 'reply', text })
  expect(() => authorize('const secret = 1')).toThrow()
  expect(() => authorize('/Users/abc/private.txt')).toThrow()
  const granted = authorize('重试一次')
  expect(fileInputs(granted)).toMatchObject([{ text: '重试一次', intervention: { targetId: 5, name: 'notes.txt' } }])
  expect(fileInputs({ ...granted, stageIndex: 0 })).toEqual([])
  expect(nodeMessages(granted)).toEqual([])
  const revoked = intervene(granted, actors, 1, state, req, { kind: 'revoke', roomId: 'reply', text: '' })
  expect(fileInputs(revoked)).toEqual([])
})

it('资料预览限制大小、类型和内容，群消息不包含附件原文', async () => {
  const file = new File(['重试一次'], 'notes.csv')
  expect(await previewAttachment(file)).toEqual({ text: '重试一次' })
  expect(() => metadata(new File(['a'], 'run.exe'))).toThrow()
  expect(() => metadata(new File([new Uint8Array(maxFileSize + 1)], 'notes.csv'))).toThrow()
  await expect(previewAttachment(new File(['\0'], 'notes.txt'))).rejects.toThrow()
  const record = applyLocal(s, localRoom(s, actors, 1), 1,
    { action: 'file', data: { id: 'file', attachment: metadata(file), content: 'private' } })
  expect(record.messages[0]).toMatchObject({ kind: 'file', stageId: 'expert', text: 'notes.csv' })
  expect(JSON.stringify(record)).not.toContain('private')
})

it('按成员、节点、日期、内容组合筛选，并保留已读提及', () => {
  const state = room(initial, 2)
  const first = { ...state.messages[0], stageId: 'expert', createdAt: new Date(2026, 11, 27, 23, 59).toISOString(), mentions: [2] }
  state.messages = [first, { ...first, id: 'second', seq: 3, stageId: 'next' }, { ...first, id: 'third', seq: 4, actorId: 3 }]
  state.readThrough = 2
  expect(searchMessages(initial, state.messages, { keyword: '重试', actor: '1', stage: '0', until: '2026-12-27' })).toEqual([first])
  expect(mentionsOf([initial], { room: state }, 2).map(m => m.read)).toEqual([true, false, false])
})

it('只有独立开关开启时通知每步结果，并给其他流程成员发送介入提醒', () => {
  const state = room(initial, 1)
  const settings = { mode: 'mentions' as const, failed: true, completed: true }
  const session = { ...initial, messages: [{ ...initial.messages[0], id: 'summary', type: 'summary' as const }, ...initial.messages] }
  const notices = (steps: boolean, seen = {}) => groupNotices([session], { room: state }, { ...settings, steps }, seen, 1).map(n => n.kind)
  expect(notices(false)).toEqual(['intervention'])
  expect(notices(true)).toEqual(['intervention', 'step'])
  expect(notices(true, { room: initial.gate!.id })).toEqual([])
  state.preference.muted = true
  expect(notices(true)).toEqual([])
})
