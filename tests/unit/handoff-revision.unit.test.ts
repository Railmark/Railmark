import { expect, it } from 'vitest'
import { useTeamStore } from '../../lib/cloud/team-store'
import { WorkspaceAdapter as api } from '../../lib/workspace-adapter'

it('invalidates signed answers on changed acceptance while preserving exactly who answered which revision', async () => {
  const teamId = 71
  useTeamStore.setState({
    activeTeamId: teamId,
    teams: [{ id: teamId, name: '隔离', role: 'owner', source: 'local', issuePrefix: 'RM' }],
    actors: [1, 2].map((id) => ({ teamId, id, kind: 'human', displayName: id === 1 ? '产品' : '研发', enabled: true })),
  })
  const requirementId = await api.saveRequirement({
    id: 0,
    title: '重试',
    versionId: 0,
    parentId: 0,
    assignee: '',
    engineerId: 2,
    productActorId: 1,
    category: 'business',
    direction: '',
    state: 'todo',
    priority: 'none',
    labels: [],
    squadId: 0,
    workflowId: 0,
    background: '',
    implementation: '',
    scope: '',
    acceptance: '重试',
    sourceUrl: '',
    projects: [],
  })
  const q = { id: 'limit', revision: 0, question: '上限', suggestion: '', impact: '', required: true, answer: '' }
  const cmd = {
    kind: 'handoff' as const,
    requirementId,
    action: 'submit' as const,
    expectedRound: 0,
    questions: [q],
    summary: '退款',
  }
  await api.plan(cmd, 1)
  const answered = { ...q, revision: 1, answer: '三次' }
  const signed = await api.plan({ ...cmd, action: 'confirm', expectedRound: 1, questions: [answered] }, 2)
  await api.addNote(requirementId, '补充一条普通日志')
  await expect(api.plan({ ...cmd, expectedRound: 1, questions: [answered] }, 3)).rejects.toThrow(/进行中/)
  await api.saveRequirement({ ...signed.requirements[0], acceptance: '只允许本人操作' })
  await expect(api.plan({ ...cmd, action: 'continue', expectedRound: 1 }, 4)).rejects.toThrow(/变更/)
  const next = await api.plan({ ...cmd, expectedRound: 1, questions: [answered] }, 4)
  const history = next.planning!.handoffs
  expect(history.at(-1)?.questions[0]).toMatchObject({
    id: 'limit',
    revision: 2,
    answerState: 'invalid',
    answer: '',
    previousAnswer: '三次',
    previousSource: { actorId: 1, actorName: '产品', revision: 1, state: 'confirmed' },
  })
  expect(history[1].questions[0]).toMatchObject({ answer: '三次', answerState: 'confirmed', revision: 1, answerActorId: 1 })
  await expect(api.plan({ ...cmd, expectedRound: 2, action: 'confirm', questions: [answered] }, 5)).rejects.toThrow(/修订/)
})
