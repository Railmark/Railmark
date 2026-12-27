import { expect, it } from 'vitest'
import { previewSteps } from '@/components/workspace/collab/flow-preview-steps'
import type { TeamActor } from '@/lib/cloud/types'
import type { CollabStage, WorkflowSnapshot } from '@/lib/collab/types'

const members: TeamActor[] = [
  { id: 1, teamId: 1, kind: 'bot', displayName: '需求主持', enabled: true },
  { id: 2, teamId: 1, kind: 'human', displayName: 'Maya Chen', enabled: true },
  { id: 3, teamId: 1, kind: 'human', displayName: 'Ivy Lee', enabled: true },
]
const stages: CollabStage[] = [
  { id: 'host', title: '需求主持', actorId: 1, slot: 'clarifier' },
  { id: 'freeze', title: '人工确认需求', actorId: 2, slot: 'freeze' },
  { id: 'review', title: '人工验收', actorId: 3, slot: 'review' },
]
const snapshot: WorkflowSnapshot = {
  version: '1', name: '交付', skipped: [], skippedIds: [], cloud: false, targetDigest: '',
  risk: { level: 2, reasons: [], multi: false, policy: {} },
  triggerState: 'todo', onPassStates: { review: 'done' },
}
const state = 'in_progress'

it('保留真人确认顺序，去重同名角色，未联动时不显示通过目标', () => {
  const result = previewSteps(stages, snapshot, members, state)
  expect(result.steps.map(step => step.confirmation).filter(Boolean)).toEqual(['人工确认需求 · Maya Chen', '人工验收 · Ivy Lee'])
  expect(result.steps[0].label).toBe('需求主持')
  expect(result.status).toBe('手动启动，需求状态保持为「开发中」')
  expect(result.steps[2].next).toBe('')
})

it('独立审批人出现在确认步骤中，配置指向跳过的节点时不提示更新', () => {
  const first = { ...stages[0], approverId: 2, title: '需求澄清' }
  const flow = { ...snapshot, stateBinding: { state, revision: 1 } }
  const result = previewSteps([first], flow, members, state)
  expect(result.steps[0]).toMatchObject({ label: '需求澄清 · 需求主持', confirmation: '需求澄清 · 审批人 Maya Chen' })
  expect(result.changes).toBe(false)
})

it('联动时过滤相同状态，保留实际变化的目标', () => {
  const flow = { ...snapshot, stateBinding: { state, revision: 1 }, onPassStates: { freeze: state, review: 'done' } }
  const result = previewSteps(stages, flow, members, state)
  expect(result.steps.map(step => step.next)).toEqual(['', '', '已完成'])
  expect(result.changes).toBe(true)
  expect(previewSteps(stages, flow, members, 'done').changes).toBe(true)
  expect(previewSteps(stages, flow, members, state).status).toBe('手动启动，当前状态为「开发中」')
})
