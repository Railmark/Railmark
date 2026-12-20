import { describe, expect, it } from 'vitest'
import { matrixSchedule, projectMatrixData, selectedCell } from '../../components/workspace/project/project-matrix-data'
import { makeDelivery, makeProject, makeReq, makeVersion } from '../browser/dashboard-fixture'

const api = makeProject(1, 'api')
const app = makeProject(2, 'app')
const idle = makeProject(3, 'idle')
const projects = [app, api, idle]
const versions = [
  makeVersion({ id: 1, name: '版本 A', pinned: true }),
  makeVersion({ id: 2, name: '版本 B', state: 'released' }),
  makeVersion({ id: 3, name: '版本 C', sortOrder: 1 }),
  makeVersion({ id: 4, name: '版本 D', sortOrder: 0 }),
]
const primary = makeDelivery(1, 'api')
const missing = { ...primary, directoryId: 11, branch: ' ' }
const frontend = makeDelivery(2, 'app')
const todo = { versionId: 1, title: '需求', projects: [primary, missing, frontend] }
const requirements = [
  makeReq({ ...todo, id: 1 }),
  makeReq({ ...todo, id: 2, state: 'done' }),
  makeReq({ ...todo, id: 3, state: 'canceled' }),
  makeReq({ ...todo, id: 4, parentId: 1 }),
  makeReq({ ...todo, id: 5, versionId: 0 }),
  makeReq({ ...todo, id: 6, versionId: 2 }),
  makeReq({ ...todo, id: 7, versionId: 3, projects: [primary] }),
  makeReq({ ...todo, id: 8, priority: 'urgent', projects: [primary] }),
]

describe('项目版本矩阵', () => {
  it('只显示进行中版本，按工作区排序并保留筛选后的项目顺序', () => {
    const { columns, rows } = projectMatrixData([idle, api], versions, requirements, 'name')
    expect(columns.map(v => v.id)).toEqual([1, 3, 4])
    expect([...rows.keys()]).toEqual([3, 1])
    expect([...rows.get(api.id)!.keys()]).toEqual([1, 3])
    expect(rows.get(idle.id)?.size).toBe(0)
    expect(projectMatrixData(projects, versions, requirements, 'custom').columns.map(v => v.id)).toEqual([1, 4, 3])
  })

  it('按项目与版本独立统计主需求和缺失分支，同一项目多目录只计一次', () => {
    const { rows } = projectMatrixData(projects, versions, requirements, 'created')
    const cell = selectedCell(rows, api.id, 1)!
    expect(cell).toMatchObject({ total: 4, done: 1 })
    expect(cell.pending.map(r => r.id)).toEqual([8, 1])
    expect(cell.missing.map(r => r.id)).toEqual([1])
    expect(selectedCell(rows, app.id, 1)).toMatchObject({ total: 3, done: 1, missing: [] })
    expect(selectedCell(rows, api.id, 3)).toMatchObject({ total: 1, done: 0, missing: [] })
    expect(rows.get(app.id)?.has(3)).toBe(false)
  })

  it('原版本已发布或关联移除后，回退到同一项目首个可用版本', () => {
    const { rows } = projectMatrixData(projects, versions, requirements, 'custom')
    expect(selectedCell(rows, api.id, 2)?.version.id).toBe(1)
    expect(selectedCell(rows, app.id, 3)?.version.id).toBe(1)
    expect(selectedCell(rows, idle.id)).toBeUndefined()
  })

  it('区分延期与缺失发布日期，不用开始日补全发布日期', () => {
    const v = { ...versions[0], startDate: '2026-12-10' }
    expect(matrixSchedule(v)).toBe('计划发布 12/20')
    expect(matrixSchedule({ ...v, health: 'off_track' })).toBe('原定 12/20 · 延期')
    expect(matrixSchedule({ ...v, releaseDate: '' })).toBe('未排期')
    expect(matrixSchedule({ ...v, health: 'off_track', releaseDate: '' })).toBe('未排期 · 延期')
  })
})
