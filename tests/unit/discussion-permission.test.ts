import { expect, it } from 'vitest'
import { readWebSnapshot, saveWebRequirement, updateWebRequirementState, writeWebSnapshot } from '@/lib/cloud/web-workspace-store'
import { makeReq } from '../browser/dashboard-fixture'

it('blocks stale body and child writes after cancellation, without blocking restoration', () => {
  const snapshot = readWebSnapshot()
  const parent = makeReq({ id: 900, state: 'canceled', versionId: 0, title: '已取消', direction: '', revision: 1 })
  const child = makeReq({ id: 901, parentId: parent.id, state: 'todo', versionId: 0, title: '子任务', direction: '', revision: 1 })
  snapshot.requirements = [parent,child]
  writeWebSnapshot(snapshot)
  expect(() => saveWebRequirement({ ...parent, state: 'todo', background: '修改' })).toThrow('需求已取消')
  expect(() => saveWebRequirement({ ...child, bodyDocument: '{}' })).toThrow('需求已取消')
  expect(() => saveWebRequirement({ ...child, id: 0 })).toThrow('需求已取消')
  updateWebRequirementState(parent.id, 'todo', 1)
  expect(saveWebRequirement({ ...child, background: '恢复后可改' })).toBe(child.id)
})
