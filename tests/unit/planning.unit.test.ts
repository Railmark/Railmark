import { expect, it } from 'vitest'
import { WorkspaceAdapter as api } from '@/lib/workspace-adapter'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { SaveRequirementInput, Version } from '@/lib/mygo'

const version: Version = {
  id: 0,
  name: 'V1',
  state: 'open',
  startDate: '2027-01-04',
  releaseDate: '2027-01-15',
  description: '',
  sortOrder: 0,
  pinned: false,
  health: 'on_track',
}
const issue: SaveRequirementInput = {
  id: 0,
  versionId: 0,
  title: '退款重试',
  category: 'business',
  direction: '',
  state: 'backlog',
  priority: 'none',
  parentId: 0,
  assignee: '',
  squadId: 0,
  workflowId: 0,
  labels: [],
  background: '',
  implementation: '',
  scope: '',
  acceptance: '',
  sourceUrl: '',
  projects: [],
}
function team(activeTeamId: number) {
  useTeamStore.setState({
    activeTeamId,
    teams: [{ id: activeTeamId, source: 'local', name: '测试', role: 'owner', issuePrefix: 'RM' }],
    actors: [1, 2, 3].map((id) => ({
      id,
      teamId: activeTeamId,
      enabled: true,
      displayName: id === 1 ? '小周' : '小林',
      kind: 'human',
    })),
  })
}

it('keeps empty goals, moves one tree and renames a line without changing the selected member', async () => {
  team(51)
  const data = await api.plan(
    { kind: 'line', line: { id: 0, name: '支付', tone: 'blue', description: '', ownerId: 1, archivedAt: '' } },
    0,
  )
  const line = data.planning!.lines[0]
  const id = await api.saveRequirement({ ...issue, businessLineId: line.id, assigneeActorId: 3, assignee: '小林' })
  const child = (await api.quickCreateSubIssue(id, '保护', 'high', '小林', 2, 1)).requirements[1]
  const versionId = await api.saveVersion(version)
  const rev = (await api.loadWorkspace()).planning!.revision
  const moved = await api.plan({ kind: 'batch', ids: [id, child.id], versionId }, rev, 'move')
  await api.plan({ kind: 'batch', ids: [id, child.id], versionId }, rev, 'move')
  await expect(api.plan({ kind: 'batch', ids: [id], versionId: 0 }, rev)).rejects.toThrow(/冲突/)
  expect(moved.planning!.goals).toHaveLength(1)
  const renamed = await api.plan({ kind: 'line', line: { ...line, name: '结算' } }, moved.planning!.revision)
  expect(renamed.requirements.map((r) => [r.versionId, r.direction, r.assigneeActorId, r.state])).toEqual([
    [versionId, '结算', 3, 'backlog'],
    [versionId, '结算', 2, 'todo'],
  ])
  const back = await api.plan({ kind: 'batch', ids: [id], versionId: 0 }, renamed.planning!.revision)
  expect(back.planning!.goals).toHaveLength(1)
  expect(back.requirements.map((r) => r.versionId)).toEqual([0, 0])
})

it('previews an inclusive overlap, rejects stale overrides and releases capacity at 100%', async () => {
  team(52)
  const v1 = await api.saveVersion(version)
  const v2 = await api.saveVersion({ ...version, name: 'V2', startDate: '2027-01-11', releaseDate: '2027-01-22' })
  const a = {
    id: 0,
    versionId: v1,
    actorId: 3,
    percent: 60,
    role: '开发',
    squadId: 0,
    revision: 0,
    startDate: version.startDate,
    endDate: version.releaseDate,
  }
  const b = { ...a, versionId: v2, percent: 50, startDate: '2027-01-11', endDate: '2027-01-22' }
  const rev = (await api.loadWorkspace()).planning!.revision
  const cmd = { kind: 'assign' as const, save: [a, b], remove: [] }
  await expect(api.plan(cmd, rev)).rejects.toThrow(/2027-01-11.*2027-01-15.*110%/)
  const result = await api.plan({ ...cmd, confirmOverload: true }, rev)
  await expect(api.plan({ ...cmd, confirmOverload: true }, rev)).rejects.toThrow(/冲突/)
  const fixed = await api.plan({ ...cmd, save: [{ ...result.planning!.assignments[1], percent: 40 }] }, rev + 1)
  expect(fixed.planning!.assignments.map((x) => x.percent)).toEqual([60, 40])
  await expect(api.plan({ ...cmd, save: [a] }, rev + 2)).rejects.toThrow(/重叠/)
  await expect(api.plan({ ...cmd, save: [{ ...a, percent: 0 }] }, rev + 2)).rejects.toThrow(/比例/)
})

it('keeps returned drafts and invalidates stale answers, then returns one decision to engineering', async () => {
  team(53)
  const id = await api.saveRequirement({ ...issue, productActorId: 1, assigneeActorId: 3 })
  const questions = ['上限', '超限'].map((question) => ({
    id: crypto.randomUUID(),
    revision: 0,
    question,
    suggestion: '',
    impact: '',
    required: true,
    answer: '',
  }))
  const request = {
    kind: 'handoff' as const,
    requirementId: id,
    action: 'submit' as const,
    summary: '退款保护',
    questions,
    expectedRound: 0,
  }
  await api.plan(request, 1)
  questions.forEach((q) => (q.revision = 1))
  request.expectedRound = 1
  const partial = [{ ...questions[0], answer: '3次' }, questions[1]]
  await api.plan({ ...request, action: 'draft', questions: partial }, 2)
  await expect(api.plan({ ...request, action: 'confirm', questions: partial }, 3)).rejects.toThrow(/必答/)
  await expect(api.plan({ ...request, action: 'return' }, 3)).rejects.toThrow(/原因/)
  await api.plan({ ...request, action: 'return', reason: '补充风险' }, 3)
  request.expectedRound = 1
  const draft = await api.plan({ ...request, summary: '第二稿' }, 4)
  await api.saveRequirement({ ...draft.requirements[0], acceptance: '显示人工入口' })
  request.expectedRound = 2
  const confirm = { ...request, action: 'confirm' as const, questions: [partial[0], { ...questions[1], answer: '人工入口' }] }
  await expect(api.plan(confirm, 6)).rejects.toThrow(/变更/)
  await api.plan(request, 6)
  confirm.expectedRound = 3
  await api.plan(confirm, 7, 'final')
  const result = await api.plan(confirm, 7, 'final')
  expect(result.planning!.handoffs.filter((x) => x.status === 'confirmed')).toHaveLength(1)
  request.expectedRound = 3
  const done = await api.plan({ ...request, action: 'continue' }, 8)
  expect(done.planning!.handoffs.at(-1)).toMatchObject({ status: 'continued', local: true, engineerId: 3 })
  expect(done.requirements[0]).toMatchObject({ state: 'backlog', versionId: 0, assigneeActorId: 3 })
})

it('cancels pending decisions without removing the signed history', async () => {
  team(54)
  const id = await api.saveRequirement({ ...issue, productActorId: 1, engineerId: 3 })
  await api.plan(
    {
      kind: 'handoff',
      action: 'submit',
      expectedRound: 0,
      summary: '验收',
      requirementId: id,
      questions: [
        { id: crypto.randomUUID(), revision: 0, question: '重试', suggestion: '', impact: '', required: true, answer: '' },
      ],
    },
    1,
  )
  const cur = (await api.loadWorkspace()).requirements.find(r => r.id === id)!
  await api.updateRequirementState(id, 'canceled', cur.revision!)
  expect((await api.loadWorkspace()).planning!.handoffs.map((h) => h.status)).toEqual(['product', 'canceled'])
})

it('matches identical questions by ID after reordering and retains only unchanged answers on partial return', async () => {
  team(55)
  const requirementId = await api.saveRequirement({ ...issue, productActorId: 1, engineerId: 3 })
  const a = { id: crypto.randomUUID(), revision: 0, question: '上限', suggestion: '', impact: '', required: true, answer: '' }
  const b = { ...a, id: crypto.randomUUID() }
  const request = {
    kind: 'handoff' as const,
    action: 'submit' as const,
    requirementId,
    expectedRound: 0,
    summary: '拆分',
    questions: [a, b],
  }
  await api.plan(request, 1)
  const x = { ...a, revision: 1, answer: '3次' }
  const y = { ...b, revision: 1, answer: '4次', needsRevision: true }
  const ret = { ...request, expectedRound: 1, action: 'return' as const, reason: '补第二项', questions: [y, x] }
  const r = await api.plan(ret, 2)
  expect(r.planning!.handoffs.at(-1)!.questions.find((q) => q.id === a.id)).toMatchObject({
    answer: '3次',
    answerState: 'draft',
    answerActorId: 1,
  })
  const changed = { ...request, expectedRound: 1, questions: [{ ...y, suggestion: '5次' }, x] }
  const next = await api.plan(changed, 3)
  const qs = next.planning!.handoffs.at(-1)!.questions
  expect(qs[0]).toMatchObject({ id: b.id, revision: 2, answer: '', previousAnswer: '4次', answerState: 'invalid' })
  expect(qs[1]).toMatchObject({ id: a.id, revision: 1, answer: '3次', answerState: 'draft' })
  const confirm = { ...changed, expectedRound: 2, action: 'confirm' as const }
  await expect(api.plan(confirm, 4)).rejects.toThrow(/修订/)
  await expect(api.plan({ ...confirm, questions: [x, x] }, 4)).rejects.toThrow(/重复/)
  await expect(api.plan({ ...confirm, questions: [x, { ...qs[0], question: '错位' }] }, 4)).rejects.toThrow(/错位/)
  const submit = { ...confirm, questions: [x, { ...qs[0], answer: '5次' }] }
  const results = await Promise.allSettled([api.plan(submit, 4), api.plan(submit, 4)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(
    (await api.loadWorkspace()).planning!.handoffs.at(-1)!.questions.map((q) => [q.id, q.answerState, q.answer]),
  ).toEqual([
    [b.id, 'confirmed', '5次'],
    [a.id, 'confirmed', '3次'],
  ])
})

it('never clips a version window or transfers active work without an atomic preview', async () => {
  team(56)
  const versionId = await api.saveVersion(version)
  await api.saveRequirement({ ...issue, versionId, plannedDate: '2027-01-15', assigneeActorId: 2 })
  const row = {
    id: 0,
    versionId,
    actorId: 2,
    percent: 60,
    role: '开发',
    squadId: 0,
    revision: 0,
    startDate: version.startDate,
    endDate: version.releaseDate,
  }
  const data = await api.plan({ kind: 'assign', save: [row], remove: [] }, 2)
  const cmd = { kind: 'version' as const, version: { ...data.versions[0], releaseDate: '2027-01-12' } }
  await expect(api.plan(cmd, 3)).rejects.toThrow(/越界/)
  const fixed = await api.plan({ ...cmd, adjust: true }, 3)
  expect(fixed.planning!.assignments[0].endDate).toBe('2027-01-12')
  expect(fixed.requirements[0].plannedDate).toBe('2027-01-12')
  const next = await api.plan(
    { kind: 'depart', actorId: 2, replacementId: 3, date: '2027-01-05', transferAssignments: true },
    4,
  )
  expect(next.requirements[0].assigneeActorId).toBe(3)
  expect(next.planning!.assignments.map((r) => [r.actorId, r.startDate, r.endDate])).toEqual([
    [2, '2027-01-04', '2027-01-04'],
    [3, '2027-01-05', '2027-01-12'],
  ])
})

it('rejects work on released versions and checks the complete edit revision before reopening', async () => {
  team(57)
  const versionId = await api.saveVersion(version)
  const id = await api.saveRequirement({ ...issue, versionId })
  const before = await api.loadWorkspace()
  await api.saveVersion({ ...before.versions[0], state: 'released' })
  await expect(api.saveVersion(before.versions[0])).rejects.toThrow(/冲突/)
  await expect(api.updateRequirementState(id, 'done', before.requirements[0].revision!)).rejects.toThrow(/已发布/)
  const current = await api.loadWorkspace()
  await api.saveVersion({ ...current.versions[0], state: 'open' })
  expect((await api.updateRequirementState(id, 'done', current.requirements[0].revision!)).requirements[0].state).toBe('done')
})

it('coalesces twenty collaboration notices but bounds a continuous burst', async () => {
  const { vi } = await import('vitest')
  const { scheduleRefresh } = await import('@/lib/cloud/refresh')
  vi.useFakeTimers()
  try {
    const fn = vi.fn()
    const refresh = scheduleRefresh(fn)
    for (let n = 0; n < 20; n++) refresh.notify()
    vi.advanceTimersByTime(299)
    expect(fn).toHaveBeenCalledTimes(0)
    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledTimes(1)
    for (let n = 0; n < 16; n++) {
      refresh.notify()
      vi.advanceTimersByTime(100)
    }
    expect(fn).toHaveBeenCalledTimes(2)
    refresh.cancel()
    vi.runAllTimers()
    expect(fn).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
