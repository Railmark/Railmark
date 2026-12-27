import { expect, test } from 'vitest'
import { apply } from '@/lib/planning/apply'
import { prepare } from '@/lib/planning/workspace'
import { changedBatchIds, plannedSlot, scheduleChanges, type Batch } from '@/components/workspace/pool/planning'
import { reverseBatch, savedRevision } from '@/components/workspace/pool/pool-batch-undo'
import { updateBatchSelection } from '@/components/workspace/pool/pool-batch-selection'
import { makeReq, makeVersion } from '../browser/dashboard-fixture'

const target = makeVersion({ id: 2, name: 'v2.9', startDate: '2026-12-29', releaseDate: '2027-01-11' })
const options = [{ value: '0' }, { value: '1' }, { value: '2' }]
function workspace() {
  return prepare({
    requirements: [
      makeReq({ id: 21, versionId: 0, title: '按标签筛选门店' }),
      makeReq({ id: 31, versionId: 0, parentId: 21, title: '筛选条件', state: 'done',
        plannedDate: '2026-12-21', plannedStartTime: '09:30', plannedEndTime: '10:00' }),
      makeReq({ id: 32, versionId: 0, parentId: 21, title: '组合测试', plannedDate: '2026-12-22',
        plannedStartTime: '13:00', plannedEndTime: '15:00' }),
      makeReq({ id: 19, versionId: 1, title: '退款通知', plannedDate: '2027-01-15' }),
    ],
    versions: [makeVersion({ id: 1, name: 'v2.8' }), target],
    projects: [], versionSortMode: 'manual', projectGrouping: false, lastVersionId: 0,
  })
}

test('全选和取消仅增删当前筛选结果，行选择仅替换已渲染页', () => {
  const original = new Set([19, 31])
  const selected = updateBatchSelection(original, [20, 21], true)
  expect([...selected]).toEqual([19, 31, 20, 21])
  expect(updateBatchSelection(selected, [20, 21], false)).toEqual(original)
  expect(updateBatchSelection(selected, [20], new Set())).toEqual(new Set([19, 31, 21]))
  expect(updateBatchSelection(original, [20], new Set([20, 99]))).toEqual(new Set([19, 31, 20]))
  expect([...original]).toEqual([19, 31])
})

test.each(['clamp', 'clear'] as const)('%s 默认保留已完成子任务日期，明确选择后覆盖，撤销同时恢复不同日期及时段', method => {
  for (const include of [false, true]) {
    const before = workspace()
    const rows = before.requirements.slice(0, 3)
    const { completed, conflicts, scheduleById } = scheduleChanges(rows, target, method, include)
    expect(completed).toBe(1)
    expect(conflicts).toBe(include ? 2 : 1)
    expect(Object.keys(scheduleById)).toEqual(include ? ['31', '32'] : ['32'])
    const command: Batch = { kind: 'batch', versionId: 2, ids: [21], dates: 'keep', scheduleById }
    const next = apply(structuredClone(before), command, before.planning.revision)
    expect(next.requirements.map(r => r.versionId)).toEqual([2, 2, 2, 1])
    const date = method === 'clear' ? '' : target.startDate
    expect(next.requirements.map(r => r.plannedDate || '')).toEqual(['', include ? date : '2026-12-21', date, '2027-01-15'])
    expect(next.requirements[2].plannedStartTime).toBe(method === 'clear' ? '' : '13:00')
    expect(next.requirements[1].state).toBe('done')
    const revision = savedRevision(before, next, command)
    expect(revision).toBe(1)
    const { undo } = reverseBatch(before, command, options)
    const restored = apply(next, undo!, revision!)
    const record = (r: typeof rows[number]) => [r.versionId, r.state, plannedSlot(r)]
    expect(restored.requirements.map(record)).toEqual(before.requirements.map(record))
  }
})

test('只有已完成子任务越界时，默认无待处理冲突', () => {
  const rows = workspace().requirements.slice(0, 2)
  expect(scheduleChanges(rows, target, undefined, false)).toEqual({ completed: 1, conflicts: 0, scheduleById: {} })
  expect(scheduleChanges(rows, target, 'keep', true)).toEqual({ completed: 1, conflicts: 1, scheduleById: {} })
})

test('拒绝越权日期、已发布版本及旧修订，回读发现其他改动时不提供撤销', () => {
  const before = workspace()
  const move: Batch = { kind: 'batch', versionId: 2, ids: [21], dates: 'keep' }
  const outside = { ...move, scheduleById: { 19: plannedSlot(before.requirements[3], '') } }
  expect(() => apply(structuredClone(before), outside, 0)).toThrow(/需求已变化/)
  const next = apply(structuredClone(before), move, 0)
  const { undo } = reverseBatch(before, move, options)
  expect(() => apply(next, undo!, 0)).toThrow(/修订冲突/)
  next.planning.revision = 7
  expect(savedRevision(before, next, move)).toBe(7)
  next.requirements[1].plannedDate = '2026-12-24'
  expect(savedRevision(before, next, move)).toBeUndefined()
  next.versions[1].state = 'released'
  expect(() => apply(next, undo!, 7)).toThrow(/已发布/)
})

test('混合原值、不可用原值会在确认前提示，未变化目标无需撤销', () => {
  const data = workspace()
  const move: Batch = { kind: 'batch', versionId: 2, ids: [21, 19] }
  expect(reverseBatch(data, move, options)).toEqual({ warning: '原值不同，无法一键撤销。' })
  expect(reverseBatch(data, { ...move, ids: [19] }, [{ value: '2' }])).toEqual({ warning: '原值不可用，无法一键撤销。' })
  expect(reverseBatch(data, { ...move, versionId: 1 }, options).undo?.ids).toEqual([21])
})


test('跳过未变化的需求，子任务单独改期保留主需求命令，改派时只提交子任务', () => {
  const rows = workspace().requirements.map(req => ({ req, changed: req.id === 32 }))
  expect(changedBatchIds([19, 21], rows, true)).toEqual([21])
  expect(changedBatchIds([19, 21, 32], rows, false)).toEqual([32])
  expect(changedBatchIds([19, 21], rows, false)).toEqual([])
})
