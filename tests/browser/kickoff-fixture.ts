import { expect, vi } from 'vitest'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { TeamActor, TeamWorkflow } from '@/lib/cloud/types'
import { useWorkspace } from '@/lib/workspace-store'
import { Automation } from '@/lib/mygo-automation'
import { Desk, type Requirement, type Workspace } from '@/lib/mygo'
import { useCollab } from '@/lib/collab/store'
import { scopeKey } from '@/lib/cloud/scope'
import { agentKey, kickoffScope } from '@/lib/kickoff/storage'

export function setup(issue?: Requirement, flow?: TeamWorkflow) {
  const owner: TeamActor = {
    id: 1,
    teamId: 1,
    kind: 'human',
    enabled: true,
    userId: 'local-owner',
    role: 'owner',
    displayName: '开发',
  }
  const saveBot = vi.fn(),
    saveWorkflow = vi.fn()
  useTeamStore.setState({
    initialized: true,
    activeTeamId: 1,
    teams: [{ id: 1, name: 'QA', spaceKey: 'local', source: 'local', role: 'owner', issuePrefix: 'Q' }],
    actors: [
      owner,
      ...(flow
        ? [{ id: 2, teamId: 1, kind: 'bot' as const, enabled: true, displayName: '问答', botEngine: 'codex' as const }]
        : []),
    ],
    squads: [],
    workflows: flow ? [flow] : [],
    saveBot,
    saveWorkflow,
  })
  const ws: Workspace = {
    projects: [],
    requirements: issue ? [issue] : [],
    versions: [],
    lastVersionId: 0,
    projectGrouping: false,
    versionSortMode: 'custom',
  }
  useWorkspace.setState({ data: ws, reload: async () => {} })
  const sessions: import('@/lib/collab/types').CollabSession[] = []
  const ledger = {
    list: async () => sessions,
    offline: () => false,
    conflicts: () => [],
    acquire: async () => 'lock',
    release: async () => {},
    confirmExecution: async () => {},
    save: vi.fn(async (s: (typeof sessions)[number]) => {
      const next = { ...s, revision: s.revision + 1 }
      sessions.splice(0, 1, next)
      return next
    }),
  }
  useCollab.setState({ sessions: [], ledger: ledger as any, key: scopeKey(), busy: [], offline: false })
  localStorage.setItem(agentKey(kickoffScope()), JSON.stringify({ provider: 'codex', ref: 'a'.repeat(64) }))
  vi.spyOn(Automation, 'workflowRecord').mockResolvedValue({ revision: 0, body: '', locked: false })
  vi.spyOn(Automation, 'detectBotRunners').mockResolvedValue([
    { id: 'codex', available: true, canAssist: true, binaryPath: '', detectedModel: '', gatewayHost: '', customGateway: false },
  ])
  vi.spyOn(Automation, 'directProviders').mockResolvedValue([])
  const execute = vi.spyOn(Automation, 'runAgent').mockRejectedValue(Error('unexpected execution'))
  const save = vi.spyOn(Desk, 'saveKickoff').mockImplementation(async (_team, _key, _id, _hash, input) => {
    const row = {
      ...input,
      id: issue?.id || 41,
      revision: 2,
      key: 'Q-41',
      sortOrder: 1,
      updatedAt: '',
      latestLog: '',
      projects: [],
    } as Requirement
    useWorkspace.setState({ data: { ...ws, requirements: [row] } })
    return row.id
  })
  const calls = vi.spyOn(Automation, 'kickoffTurn').mockImplementation(async (_provider, _ref, input) => {
    const { operation, data } = JSON.parse(input)
    if (operation === 'diagram') return JSON.stringify({
      nodes: [
        { id: 'n1', kind: 'start', title: data.title, detail: '', inferred: false, refs: ['C1'] },
        { id: 'n2', kind: 'success', title: '完成', detail: '', inferred: false, refs: ['C1'] },
      ],
      edges: [{ source: 'n1', target: 'n2', kind: 'next', label: '', inferred: false, refs: ['C1'] }],
    })
    const question = operation === 'clarify' && !issue && !data.input ? '部分导入失败怎么办？' : ''
    return JSON.stringify({
      question,
      title: issue?.title || '批量导入',
      reason: '匹配验收项',
      choice: '9',
      lookup: '',
      assumption: '',
      steps:
        operation === 'revise'
          ? [{ role: 'custom', title: '更新任务', instructions: '核对筛选条件' }]
          : operation === 'create'
            ? [{ role: 'custom', title: '分析', instructions: '分析超时重试' }]
            : [],
      acceptance: issue?.acceptance || (data.input ? '仅重试失败行' : '保留成功行'),
    })
  })
  const clean = () => {
    for (const fn of [execute, save, saveBot, saveWorkflow, ledger.save]) expect(fn).not.toHaveBeenCalled()
  }
  return { clean, calls, save, execute, ledger, saveBot, saveWorkflow }
}
