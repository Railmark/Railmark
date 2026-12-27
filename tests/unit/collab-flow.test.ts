import { expect, it } from 'vitest'
import { compileFlow, restoreFlow } from '@/lib/collab/flow-plan'
import { activeSummary, nodeInputs, nodeMessages } from '@/lib/collab/flow-inputs'
import { commentEdit, retryEdit } from '@/lib/collab/comment-edit'
import { revise } from '@/lib/collab/revision'
import { reviewMessage, reviewRecords } from '@/lib/collab/node-output'
import { canReceiveTransfer, flowParticipant } from '@/lib/collab/participants'
import { groupRecords } from '@/lib/collab/group-records'
import { conclude, message, pause, reply } from '@/lib/collab/relay'
import { startConsultation } from '@/lib/collab/consultation'
import type { CollabSession } from '@/lib/collab/types'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import type { Requirement } from '@/lib/mygo'

const req: Requirement = {
  id: 8, title: '文案调整', acceptance: '显示新文案', productActorId: 1, projects: [],
  versionId: 1, key: 'RM-8', parentId: 0, category: '', direction: '', state: 'todo', priority: 'normal',
  assignee: '', labels: [], sortOrder: 0, squadId: 0, workflowId: 9, background: '', implementation: '',
  scope: '', sourceUrl: '', updatedAt: '', latestLog: '',
}
const actors: TeamActor[] = [
  { id: 1, teamId: 1, kind: 'human', displayName: '产品', enabled: true, role: 'owner' },
  { id: 2, teamId: 1, kind: 'human', displayName: '审批人', enabled: true },
  ...(['sre', 'sql_review', undefined, undefined] as const).map((slot, i): TeamActor => ({
    id: i + 3, teamId: 1, kind: 'bot', displayName: '专家' + i, enabled: true,
    botConfig: { slotKey: slot },
  })),
]
const flow: TeamWorkflow = {
  id: 9, teamId: 1, enabled: true, isDefault: true, name: '专家会审', description: '',
  nodes: ['start', 'left', 'right', 'skipped', 'join'].map((id, i) => ({
    id, position: { x: 0, y: 0 }, data: { title: id, kind: i === 0 ? 'trigger' : 'bot', botActorId: i + 2,
      condition: i === 3 ? 'critical' : undefined },
  })),
  edges: [['start', 'left'], ['start', 'right'], ['start', 'skipped'], ['left', 'join'], ['right', 'join'],
    ['skipped', 'join'], ['join', 'left']].map(([source, target], i) => ({ source, target, id: String(i) })),
}
const ctx = { teamId: 1, actors, workflows: [flow], squads: [], cloud: false, requirement: req }
const outcome = { summary: '已确认', unverifiedItems: [] }

function session(): CollabSession {
  return { ...compileFlow(ctx, flow, 2, {}, { approvals: { join: 2 } }), id: 's', name: '会话',
    requirementId: 8, requirementKey: 'RM-8', workflowId: 9, status: 'running', stageIndex: 0,
    messages: [], docs: [], comments: [], assets: [], revision: 0, updatedAt: '' }
}

it('冻结入口与通过状态，跳过条件节点时沿上游取有效产物并保留跳过原因', () => {
  const canvas = structuredClone(flow)
  canvas.nodes[0].data.triggerState = 'backlog'
  canvas.nodes[1].data.onPassState = 'in_review'
  canvas.nodes[4].data.inputNodeIds = ['skipped', 'right']
  canvas.edges.push({ source: 'left', target: 'skipped', id: 'extra' })
  canvas.edges = canvas.edges.filter(edge => !(edge.source === 'start' && edge.target === 'skipped'))
  const preview = compileFlow({ ...ctx, workflows: [canvas] }, canvas, 1)
  expect(preview.workflowSnapshot).toMatchObject({ triggerState: 'backlog', onPassStates: { left: 'in_review' },
    skipReasons: { skipped: '仅 L4 · L1' } })
  expect(preview.stages.find(stage => stage.id === 'join')?.inputs).toEqual(['left', 'right'])
  canvas.nodes[0].data.triggerState = 'todo'
  expect(compileFlow({ ...ctx, workflows: [canvas] }, canvas, 1).workflowSnapshot.version).not.toBe(preview.workflowSnapshot.version)
  expect(req.state).toBe('todo')
})

it('无主持的自定义流程按声明的上下游转交核对', () => {
  const s = conclude({ ...session(), stageIndex: 1 }, req, outcome, 1)
  const ref = s.messages.at(-1)!
  const { opening } = startConsultation(s, 1, actors, { text: '', referenceId: ref.id })
  expect(opening.recipients).toEqual([3])
  expect(opening.text).toContain('join')
})

it('冻结实际编排和审批人，画布变更后仍按原节点执行', () => {
  const s = session()
  expect(s.creatorActorId).toBe(2)
  expect(s.workflowSnapshot).toMatchObject({ skippedIds: ['skipped'], skipped: ['skipped'] })
  expect(s.stages.map(stage => stage.id)).toEqual(['freeze', 'left', 'right', 'join', 'review'])
  expect(s.stages[1].wave).toBe(s.stages[2].wave)
  expect(s.stages[3]).toMatchObject({ inputs: ['left', 'right'], rejectTo: 'left', approverId: 2 })
  expect(restoreFlow(s, { ...ctx, workflows: [] }).steps[3]).toMatchObject({ id: 'join', rejectTo: 'left' })
  expect(compileFlow(ctx, flow, 2).workflowSnapshot.version).not.toBe(s.workflowSnapshot?.version)
  expect(() => restoreFlow(s, { ...ctx, actors: actors.filter(a => a.id !== 2) })).toThrow('失效')
})

it('人工节点经独立审批后，消费节点引用执行人的确认记录和审批人的决定', () => {
  const preview = compileFlow(ctx, flow, 1, {}, { bindings: { left: 1 }, approvals: { left: 2 } })
  const s = pause({ ...session(), ...preview, stageIndex: 1 }, 1, 1, 'question', '请确认')
  const pending = reply(s, 1, '同意方案', 'accept', false, actors)
  expect(pending.gate).toMatchObject({ approval: true, ownerActorId: 2 })
  expect(() => nodeInputs(pending, 3)).toThrow('审批人')
  const approved = reply(pending, 2, '', 'accept', false, actors)
  const next = conclude(approved, req, outcome, 1)
  expect(nodeInputs(next, 3)[0]).toMatchObject({
    text: '同意方案', messageId: pending.messages.at(-2)?.id, approvalId: approved.messages.at(-1)?.id,
  })
})

it.each(['sre', 'sql_review', 'custom'])('真人 %s 节点提交正文后推进并保留原文和版本', slot => {
  const preview = compileFlow(ctx, flow, 1, {}, { bindings: { left: 1 } })
  const s = pause({ ...session(), ...preview, stageIndex: 1 }, 1, 1, 'question', '请完成并确认节点结论')
  s.stages[1].slot = slot
  const text = '需要幂等重试，稳定性复核通过'
  expect(() => reply(s, 1, '@审批人 请处理', 'transfer', false, actors)).toThrow('不可转交')
  const submitted = reply(s, 1, text, undefined, false, actors, { ...req, revision: 42 })
  expect(submitted).toMatchObject({ stageIndex: 2, status: 'running', gate: undefined })
  expect(submitted.messages.at(-1)).toMatchObject({ type: 'human', actorId: 1, text, inputRevision: 42 })
  const next = conclude(submitted, req, outcome, 1)
  expect(nodeInputs(next, 3)[0]).toMatchObject({ text, messageId: submitted.messages.at(-1)?.id })
})

it('真人正文进入独立审批，只有指定审批人确认后才能被下游消费', () => {
  const preview = compileFlow(ctx, flow, 1, {}, { bindings: { left: 1 }, approvals: { left: 2 } })
  const s = pause({ ...session(), ...preview, stageIndex: 1 }, 1, 1, 'question', '请完成并确认节点结论')
  const text = '需要幂等重试，稳定性复核通过'
  const pending = reply(s, 1, text, undefined, false, actors, req)
  expect(pending.gate).toMatchObject({ approval: true, ownerActorId: 2 })
  expect(() => reply(pending, 1, '', 'accept', false, actors)).toThrow('指定负责人')
  expect(() => nodeInputs(pending, 3)).toThrow('审批人')
  const note = reply(pending, 2, '补充说明', undefined, false, actors)
  expect(note.gate).toEqual(pending.gate)
  const approved = reply(note, 2, '同意', 'accept', false, actors)
  expect(approved.stageIndex).toBe(2)
  expect(nodeInputs(conclude(approved, req, outcome, 1), 3)[0]).toMatchObject({
    text, messageId: pending.messages.at(-2)?.id, approvalId: approved.messages.at(-1)?.id,
  })
})

it('普通文字只在可提交产物的真人执行节点生效，冻结和最终验收仍须确认', () => {
  const s = session()
  const freeze = pause(s, 1, 1, 'question', '请确认')
  expect(() => reply(freeze, 1, '暂时保留意见', undefined, false, actors)).toThrow('退回路径')
  const review = pause({ ...s, stageIndex: s.stages.length - 1 }, 1, 1, 'acceptance', '请验收')
  expect(() => reply(review, 1, '暂时保留意见', undefined, false, actors)).toThrow('退回路径')
})

it('正式审批后保护文档，普通批注仍可提交，退回原节点后可重新修订', () => {
  const s = session()
  s.stages[1] = { ...s.stages[1], slot: 'architect', approverId: 2 }
  const draft = conclude({ ...s, stageIndex: 1 }, req, outcome, 1)
  const doc = draft.docs[0]
  const row = { actorId: 2, docId: doc.id, anchor: '1', text: '@专家0 修订', createdAt: '' }
  expect(commentEdit(draft, row, actors)).toMatchObject({ stageIndex: 1 })
  const approved = reply(draft, 2, '', 'accept', false, actors)
  expect(commentEdit(approved, { ...row, text: '保留意见' }, actors)).toBeUndefined()
  expect(() => commentEdit(approved, row, actors)).toThrow('请先按流程退回')
  expect(() => revise(approved, req, 3, doc.id, '1', { ...outcome, replacement: '新版' })).toThrow('请先按流程退回')
  const failed = message({ ...approved, comments: [row] }, 3, 'failed', '失败', { commentIndex: 0, stageIndex: 1 })
  expect(() => retryEdit(failed, failed, 0, 2, actors)).toThrow('请先按流程退回')
  const joined = conclude(conclude(approved, req, outcome, 1), req, outcome, 1)
  const returned = reply(joined, 2, '修订', 'reject', false, actors)
  expect(commentEdit(returned, row, actors)).toMatchObject({ stageIndex: 1 })
})

it('只给汇合点提供声明的输入，退回使目标和消费节点失效，保留同波独立产物', () => {
  let s = { ...session(), stageIndex: 1 }
  s = conclude(s, req, { ...outcome, summary: '左侧旧版' }, 1)
  s = conclude(s, req, { ...outcome, summary: '右侧' }, 1)
  s = message(s, 6, 'summary', '咨询内容', { consultationId: 'c' })
  expect(nodeInputs(s, 3).map(input => input.text)).toEqual(['左侧旧版', '右侧'])
  s = conclude(s, req, outcome, 1)
  expect(s.gate).toMatchObject({ approval: true, ownerActorId: 2 })
  expect(reply(s, 2, '普通消息', undefined, false, actors).gate).toEqual(s.gate)
  expect(() => reply(s, 1, '', 'accept', false, actors)).toThrow()
  expect(reply(s, 2, '', 'accept', false, actors).messages.at(-1)).toMatchObject({ approvedNodeId: 'join' })
  s = reply(s, 2, '请修订', 'reject', false, actors)
  expect(s.stageIndex).toBe(1)
  expect(activeSummary(s, 1)).toBeUndefined()
  expect(activeSummary(s, 2)?.text).toBe('右侧')
  expect(activeSummary(s, 3)).toBeUndefined()
  expect(() => nodeInputs(s, 3)).toThrow('缺少')
  s = conclude(s, req, { ...outcome, summary: '左侧新版' }, 1)
  expect(nodeInputs(s, 3).map(input => input.text)).toEqual(['左侧新版', '右侧'])
})

it('转交使用选中的成员 ID，姓名或理由中的 @ 不会改写接收人', () => {
  const s = pause({ ...session(), stageIndex: 1 }, 3, 1, 'question', '请核对')
  const roster = [actors[0], { ...actors[1], displayName: '产品@王' }, ...actors.slice(2),
    { ...actors[1], id: 7, displayName: '王' }]
  const send = () => reply(s, 1, '请和 @王 核实', 'transfer', false, roster, req, false, 2)
  expect(send().gate).toMatchObject({ ownerActorId: 2, reason: '@产品@王 请和 @王 核实' })
  expect(send().messages.at(-2)?.transferTo).toBe(2)
  roster[1].enabled = false
  expect(send).toThrow('请指定一位其他团队成员')
})

it('普通点名不转交，只允许当前责任人显式转交单一真人', () => {
  const s = pause({ ...session(), stageIndex: 1 }, 3, 1, 'question', '请核对')
  const send = (action?: 'transfer', me = 1) => reply(s, me, '@审批人 请核实', action, false, actors)
  expect(send().gate).toEqual(s.gate)
  expect(send('transfer').gate).toMatchObject({ ownerActorId: 2, reason: '@审批人 请核实' })
  expect(send('transfer').messages.at(-2)?.transferTo).toBe(2)
  expect(() => send('transfer', 2)).toThrow()
  expect(() => reply(s, 1, '@专家0 请核实', 'transfer', false, actors)).toThrow()
  const unassigned = { ...actors[1], id: 7, displayName: '临时成员' }
  expect(() => reply(s, 1, '@临时成员 请核实', 'transfer', false, [...actors, unassigned])).toThrow()
  const old = { ...s, creatorActorId: undefined }
  expect(canReceiveTransfer(old, 7, [7])).toBe(false)
  expect(canReceiveTransfer(old, 7)).toBe(true)
  const previous = message(s, 1, 'human', '已转交', { transferTo: 7 })
  expect(flowParticipant(previous, 7)).toBe(false)
  expect(flowParticipant({ ...previous, gate: { ...s.gate!, ownerActorId: 7 } }, 7)).toBe(true)
})

it('评审处理仅追加留痕，不影响节点审批、上下游输入和正式阶段记录', () => {
  let s: CollabSession = { ...session(), creatorActorId: 1, stageIndex: 1 }
  s.stages[3].nodePolicy = { questions: false, review: true, requirements: '', outputName: '评审意见' }
  s = conclude(s, req, { ...outcome, summary: '左侧草案' }, 1)
  s = conclude(s, req, { ...outcome, summary: '右侧草案' }, 1)
  const inputId = nodeInputs(s, 3)[0].messageId!
  const findings = [{ inputId, quote: '左侧草案', text: '补充限制' }]
  expect(() => conclude(s, req, { ...outcome, findings: [{ ...findings[0], quote: '未出现的内容' }] }, 1)).toThrow('原文')
  s = conclude(s, req, { ...outcome, output: '评审正文', findings }, 1)
  const id = reviewRecords(s)[0].finding.id
  const action = { id, action: 'close' as const, evidence: '依据已核实', basis: { inputId, quote: '左侧草案' } }
  expect(() => reviewMessage(s, 3, action)).toThrow('审批人')
  expect(() => reviewMessage({ ...s, status: 'completed' }, 1, action)).toThrow()
  const closed = reviewMessage(s, 2, action)
  expect(closed.gate).toEqual(s.gate)
  expect(nodeMessages(closed)).toEqual(nodeMessages(s))
  expect(groupRecords(closed)).toEqual(groupRecords(s))
  expect(() => reviewMessage(closed, 1, action)).toThrow('状态')
  const reopened = reviewMessage(closed, 1, { ...action, action: 'reopen' })
  expect(reviewRecords(reopened)[0]).toMatchObject({ status: 'open', history: [closed.messages.at(-1), reopened.messages.at(-1)] })
  expect(reviewRecords(s)[0].history).toEqual([])
  const approved = reply(reopened, 2, '', 'accept', false, actors)
  expect(nodeInputs(approved, 4)[0]).toMatchObject({ output: '评审正文' })
})
