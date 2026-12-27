import { expect, it } from 'vitest'
import { collabFlows, frozenRequirement } from '@/components/workspace/collab/new-collab-flows'
import type { TeamWorkflow } from '@/lib/cloud/types'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement, Version } from '@/lib/mygo'

const req = { id: 1, versionId: 10, workflowId: 2 } as Requirement
const workflows = [2, 3, 4, 5, 6].map(id => ({
  id, enabled: id !== 5, teamId: id === 6 ? 2 : 1, isDefault: id === 4,
} as TeamWorkflow))
const session = { id: 'a', requirementId: 1, workflowId: 2, status: 'running' } as CollabSession

it('新需求保留指定编排，切换时仅可选当前团队启用的编排', () => {
  const options = collabFlows(req, [], workflows, 1, 3)
  expect(options.available.map(f => f.id)).toEqual([2, 3, 4])
  expect(options.flow?.id).toBe(2)
  expect(collabFlows(req, [], workflows, 1, 3, 4).flow?.id).toBe(4)
  expect(collabFlows(req, [], workflows, 1, 3, 5).flow).toBeUndefined()
})

it.each(['running', 'blocked', 'failed'] as const)('已有 %s 会话时推荐其他编排，原编排只可复用', status => {
  const sessions = [{ ...session, status }, { ...session, requirementId: 2, workflowId: 3 }]
  const options = collabFlows(req, sessions, workflows, 1, 3)
  expect(options.available.map(f => f.id)).toEqual([3, 4])
  expect(options.flow?.id).toBe(3)
  expect(collabFlows(req, sessions, workflows, 1, 3, 2).existing).toBe(sessions[0])
  expect(collabFlows(req, sessions, workflows.slice(0, 1), 1).available).toEqual([])
})

it('已完成会话允许使用原编排再次发起', () => {
  const options = collabFlows(req, [{ ...session, status: 'completed' }], workflows.slice(0, 1), 1)
  expect(options.flow?.id).toBe(2)
  expect(options.existing).toBeUndefined()
})

it('已取消需求和已发布版本下的需求禁止新建', () => {
  const frozen = frozenRequirement([{ id: 10, state: 'released' } as Version])
  expect(frozen(req)).toBe(true)
  expect(frozen({ ...req, versionId: 11, state: 'canceled' })).toBe(true)
  expect(frozen({ ...req, versionId: 11 })).toBe(false)
})
