import { describe, expect, it } from 'vitest'
import { boardData, dueLabel, monthBounds, nearestScheduleMonth, scheduleSpan, summarize } from '../../components/workspace/dashboard/dashboard-data'
import { UNASSIGNED_DIRECTION } from '../../lib/business-lines'
import type { Requirement, Version, Workspace } from '../../lib/mygo'

const version: Version = {
  id: 1, state: 'open', health: 'on_track', name: '新版本', startDate: '', releaseDate: '',
  pinned: true, description: '', sortOrder: 0,
}

describe('dashboard schedule', () => {
  const month = monthBounds('2028-02')
  const today = '2028-02-15'
  const span = (patch: Partial<Version>) => scheduleSpan({ ...version, ...patch }, month, today)

  it('finds the closest month containing a schedule, ignoring undated rows and including extensions', () => {
    const row = (patch: Partial<Version>) => summarize({ ...version, ...patch }, [])
    expect(nearestScheduleMonth([row({})], '2028-02', today)).toBe('')
    const before = row({ releaseDate: '2027-12-18' })
    const after = row({ startDate: '2028-03-02', releaseDate: '2028-06-11' })
    expect(nearestScheduleMonth([before, after], '2028-01', today)).toBe('2027-12')
    expect(nearestScheduleMonth([before, after], '2028-02', today)).toBe('2028-03')
    const late = row({ releaseDate: '2027-12-18', health: 'off_track' })
    expect(nearestScheduleMonth([late], '2028-03', today)).toBe('2028-02')
  })

  it('clips ranges on both sides of a leap month without inventing release markers', () => {
    expect(month.count).toBe(29)
    expect(span({ startDate: '2028-01-30', releaseDate: '2028-03-02' })).toMatchObject({
      start: 0, end: 29, startVisible: false, endVisible: false,
    })
    expect(span({ startDate: '2028-02-01', releaseDate: '2028-02-29' })).toMatchObject({
      start: 0.5, end: 28.5, startVisible: true, endVisible: true,
    })
    expect(span({ startDate: '2028-03-01' })).toBeNull()
    expect(span({ releaseDate: '2028-01-31' })).toBeNull()
  })

  it('distinguishes absent dates, point events, and a complete period', () => {
    expect(span({})).toEqual({ kind: 'unscheduled' })
    for (const patch of [{ startDate: today }, { releaseDate: today }, { startDate: today, releaseDate: today }]) {
      expect(span(patch)).toMatchObject({ kind: 'scheduled', start: 14.5, end: 14.5, daysLate: 0 })
    }
    expect(dueLabel({ ...version, releaseDate: today }, today)).toBe('今天到期')
    expect(dueLabel({ ...version, releaseDate: '2028-02-16' }, today)).toBe('明天到期')
  })

  it('draws only actual off-track overrun, including from a previous month', () => {
    const late = { releaseDate: '2028-01-31', health: 'off_track' }
    expect(span(late)).toMatchObject({ end: 0, endVisible: false, delayEnd: 14.5, daysLate: 15 })
    expect(span({ ...late, state: 'released' })).toBeNull()
    expect(span({ ...late, health: 'at_risk' })).toBeNull()
    expect(span({ ...late, releaseDate: '2028-02-18' })).toMatchObject({ daysLate: 0 })
  })
})

describe('dashboard scope', () => {
  const data: Workspace = {
    versions: [
      { ...version, health: 'at_risk' },
      { ...version, id: 2, state: 'released', health: 'off_track' },
      { ...version, id: 3, pinned: false },
    ],
    requirements: [
      { id: 20, versionId: 1, direction: '核心交易', state: 'done', projects: [] },
      { id: 21, versionId: 1, direction: '核心交易', state: 'todo', priority: 'low', projects: [] },
      { id: 22, versionId: 1, direction: '核心交易', state: 'testing', priority: 'urgent', projects: [] },
      { id: 23, versionId: 1, direction: '核心交易', state: 'canceled', projects: [] },
      { id: 24, versionId: 1, parentId: 22, direction: '核心交易', state: 'todo', projects: [] },
      { id: 25, versionId: 1, direction: '', state: 'todo', projects: [] },
      { id: 26, versionId: 2, direction: '核心交易', state: 'done', projects: [] },
      { id: 27, versionId: 0, direction: '核心交易', state: 'todo', projects: [] },
    ].map((item): Requirement => ({
      parentId: 0, title: '测试需求', key: 'RM-' + item.id, category: 'business', assignee: '', labels: [],
      sortOrder: item.id, squadId: 0, workflowId: 0, background: '', scope: '', sourceUrl: '', implementation: '',
      acceptance: '', updatedAt: '', latestLog: '', ...item, priority: item.priority ?? 'medium',
    })),
    projects: [], lastVersionId: 0, projectGrouping: false, versionSortMode: 'custom',
  }

  it('counts main requirements only, excludes the pool, and never flags released versions', () => {
    const board = boardData(data, '', 'all')
    expect(board.counts).toEqual({ all: 3, open: 2, released: 1, attention: 1 })
    expect(board.rows.map(r => r.total)).toEqual([5, 0, 1])
    expect(board.groups.get(UNASSIGNED_DIRECTION)?.[0].total).toBe(1)
    expect(boardData(data, '', 'released').risks).toEqual([])
  })

  it('applies business scope before health counts and ranks the remaining actionable items', () => {
    const board = boardData(data, '核心交易', 'attention')
    expect(board.counts).toEqual({ all: 2, open: 1, released: 1, attention: 1 })
    expect(board.rows).toHaveLength(1)
    expect(board.risks[0]).toMatchObject({ total: 4, done: 1 })
    expect(board.risks[0].pending.map(r => r.id)).toEqual([22, 21])
    expect(boardData(data, UNASSIGNED_DIRECTION, 'released').rows).toEqual([])
  })
})
