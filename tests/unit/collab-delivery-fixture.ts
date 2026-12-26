import { beforeEach, expect, it, vi } from 'vitest'
import { buildStarterWorkflow } from '@/lib/cloud/workflow-templates'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import { coderA, makeDelivery, memStorage, owner, signed, snapshot, tester } from './cloud-workflow-migration-fixtures'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), edit: vi.fn(), verify: vi.fn(), env: vi.fn(), team: vi.fn(), lease: vi.fn(),
}))
export { mocks }
vi.mock('@/lib/cloud/scope', () => ({
  generation: () => 1, ensureCurrent: () => {}, scopeKey: () => 'test', subscribeScope: () => () => {},
}))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: mocks.team } }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }))
vi.mock('@/lib/cloud/workflow-auth', () => ({ syncCloudExecutionSession: () => {} }))
vi.mock('@/lib/collab/ledger-cloud', () => ({ checkDeliveryLease: mocks.lease }))
vi.mock('@/components/workspace/requirement/use-workflow-record', () => ({ workflowEnvironment: mocks.env }))
vi.mock('@/components/workspace/requirement/workflow-execution-watch', () => ({ watchExecutionInputs: () => () => {} }))
vi.mock('@/lib/mygo-automation', () => ({
  Automation: { editWorkflow: mocks.edit, verifyWorkflow: mocks.verify, cancelWorkflowJob: vi.fn() },
}))
vi.mock('mygo-runtime', () => ({ Channel: class { close() {} } }))

export const actors = [owner, { ...coderA, botRole: 'coder' as const }, { ...tester, botRole: 'verifier' as const },
  { ...coderA, id: 4, botRole: 'planner' as const, botConfig: { slotKey: 'architect' as const } }]
export const workflow = buildStarterWorkflow(10, actors, 21)
export const target = makeDelivery(42, 7, 'orders-api', 'backend', 'manual')
export const req = { id: 88, title: '历史迁移', scope: '国内', implementation: '', acceptance: 'AC1 兼容通过',
  projects: [target], productActorId: 1, workflowId: 21, squadId: 0 } as Requirement
export const session: CollabSession = {
  id: crypto.randomUUID(), name: '交付', requirementId: 88, requirementKey: 'RM-88', revision: 5,
  workflowId: 21, stageIndex: 3, status: 'running', updatedAt: '', docs: [], comments: [], assets: [],
  stages: ['clarifier', 'freeze', 'architect', 'coder', 'tester', 'review'].map((slot, i) => ({
    actorId: [4, 1, 4, 2, 3, 1][i], slot, title: slot,
  })),
  messages: [{ id: '1', actorId: 4, stageIndex: 2, type: 'summary', text: '确认结构', createdAt: '' }],
}
export const request = {
  mode: 'cloud', spaceKey: 'test', gitScope: 'git', cloudTeamId: 10, actorId: '2', stage: 'coder',
  sessionId: session.id, runId: crypto.randomUUID(), engine: 'codex', model: '', thinking: '',
}
export const artifact = { artifact: '20261222-101010', digest: 'a'.repeat(64), baseCommit: 'b'.repeat(40) }
export let journal = ''

beforeEach(() => {
  vi.stubGlobal('localStorage', memStorage())
  vi.resetAllMocks()
  mocks.lease.mockResolvedValue('private-session-token')
  mocks.team.mockReturnValue({ activeTeamId: 10, actors, workflows: [workflow], squads: [] })
  mocks.env.mockReturnValue({ actors, userId: 'u1', cloud: true, localExecution: true, projects: [target], history: [signed], snapshot })
  let revision = 0
  journal = ''
  mocks.rpc.mockImplementation((name: string, params: Record<string, unknown>) => ({
    abortSignal: async () => {
      if (name === 'workflow_record_read') return { data: { revision, body: journal }, error: null }
      expect(params.p_expected).toEqual(revision)
      expect(['workflow_lease_acquire', 'workflow_lease_commit', 'workflow_collab_restart', 'workflow_history_restart']).toContain(name)
      journal = String(params.p_body)
      return { data: { revision: ++revision, serverNow: new Date().toISOString(), expiresAt: new Date(Date.now() + 90000).toISOString(),
        leaseId: 'private-id', leaseToken: 'private-token' }, error: null }
    },
  }))
  mocks.edit.mockResolvedValue({ ...artifact, branch: target.branch, directory: '/Users/test/worktree', summary: '已修改',
    changes: [{ path: 'src/index.ts', status: 'M' }], moreChanges: false })
  mocks.verify.mockResolvedValue({ ...artifact, base: artifact.baseCommit, status: 'passed', report: '通过', diff: '' })
})
