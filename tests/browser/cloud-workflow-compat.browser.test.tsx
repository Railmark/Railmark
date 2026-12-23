import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { RequirementWorkflow } from '@/components/workspace/requirement/requirement-workflow'
import { workflowStorageKeys } from '@/components/workspace/requirement/use-workflow-record'
import { scopeKey } from '@/lib/cloud/scope'
import { useTeamStore } from '@/lib/cloud/team-store'
import type { Team, TeamActor } from '@/lib/cloud/types'
import type { Delivery, Requirement, Version } from '@/lib/mygo'
import { resolvePlan } from '@/lib/orchestration/plan'
import { start } from '@/lib/orchestration/run'
import { useWorkspace } from '@/lib/workspace-store'

const rpcMock = vi.fn()
vi.mock('@/lib/cloud/supabase-client', () => ({
  getSupabase: () => ({ rpc: (...args: unknown[]) => { const p = rpcMock(...args); return Object.assign(Promise.resolve(p), { abortSignal: () => p }) } }),
  isSupabaseConfigured: () => true,
}))

const team: Team = { id: 10, name: '云端团队', issuePrefix: 'RM', source: 'cloud', role: 'owner' }
const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
const coder: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const tester: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

function makeDelivery(projectId: number, directoryId: number, projectName: string, bindingState?: Delivery['bindingState']): Delivery {
  return {
    projectId, directoryId, projectName, path: '', group: 'backend', state: 'todo',
    branch: 'feat/legacy', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

function makeRequirement(projects: Delivery[], state = 'todo'): Requirement {
  return {
    id: 77, versionId: 5, key: 'RM-77', parentId: 0, title: '旧存档兼容', category: 'feature',
    direction: '核心', state, priority: 'medium', assignee: '产品', labels: [], sortOrder: 1,
    squadId: 0, workflowId: 0, background: '', implementation: '', scope: '国内',
    acceptance: 'AC1 历史可读', sourceUrl: '', updatedAt: '', latestLog: '', projects,
  }
}

function seedLegacyCache(req: Requirement, sensitive: boolean) {
  const snapshot = JSON.stringify({ title: req.title, implementation: '', scope: req.scope, acceptance: req.acceptance, children: [] })
  const legacyTarget = { directoryId: 7, projectName: 'orders-api', branch: 'feat/legacy', group: 'backend' }
  const plan = resolvePlan({
    teamId: 10, cloud: false, actors: [owner, coder, tester], squads: [], workflows: [],
    requirement: { id: 77, squadId: 0, workflowId: 0, projects: [{ ...legacyTarget, projectId: 0, path: '', state: 'todo', baseBranch: 'main', pushTarget: '', conflicts: [] }] },
  }, { workflow: 'signed' })
  const run = start({ ...plan, cloud: undefined as unknown as boolean, targets: [legacyTarget] }, snapshot)
  run.log = [{
    step: plan.steps[0], round: 1, at: '2026-12-01T10:00:00Z', kind: 'freeze', by: '产品', text: '已确认 v1', operatorId: 1,
  }]
  const payload = {
    policy: { workflow: 'signed', targetActors: { '[7,"backend"]': 2 } },
    run,
    pending: {
      text: sensitive ? '包含本机路径 /Users/alice/secret/app.ts 与 sk-secret1234567890' : '待核对',
      evidence: {},
      resolutions: {},
    },
  }
  const keys = workflowStorageKeys(req, scopeKey(useTeamStore.getState()), team, false)
  localStorage.setItem(keys.storage, JSON.stringify(payload))
  return keys.storage
}

describe('RequirementWorkflow 云端历史迁移与边界行为 (browser)', () => {
  beforeEach(async () => {
    await page.viewport(1280, 820)
    rpcMock.mockReset()
    localStorage.clear()
    useTeamStore.setState({
      initialized: true,
      user: { id: 'u1', email: 'u1@example.com', name: '产品' },
      teams: [team],
      activeTeamId: 10,
      actors: [owner, coder, tester],
      squads: [],
      workflows: [],
    })
  })

  afterEach(() => { localStorage.clear() })

  it('无法唯一映射的同组多仓旧存档以只读历史展示，保留 localStorage 且不触发写 RPC', async () => {
    const req = makeRequirement([makeDelivery(42, 0, 'orders-api'), makeDelivery(43, 0, 'billing-api')])
    const version: Version = { id: 5, name: 'v1', state: 'active', startDate: '', releaseDate: '', description: '', sortOrder: 1, pinned: false, health: 'green' }
    useWorkspace.setState({ data: { versions: [version], requirements: [req], projects: [], lastVersionId: 5, projectGrouping: false, versionSortMode: 'manual' } })
    const key = seedLegacyCache(req, false)

    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      throw Error('unexpected write rpc ' + fn)
    })

    const screen = await render(<RequirementWorkflow requirement={req} readOnly={false} />)
    try {
      await expect.element(page.getByText(/无法唯一映射/)).toBeVisible()
      expect(localStorage.getItem(key)).toBeTruthy()
      expect(rpcMock.mock.calls.every(([fn]) => fn === 'workflow_record_read')).toBe(true)
    } finally { await screen.unmount() }
  })

  it('已发布版本的本地旧缓存只读恢复且不触发冻结写入', async () => {
    const req = makeRequirement([makeDelivery(42, 0, 'orders-api')])
    const released: Version = { id: 5, name: 'v1', state: 'released', startDate: '', releaseDate: '', description: '', sortOrder: 1, pinned: false, health: 'green' }
    useWorkspace.setState({ data: { versions: [released], requirements: [req], projects: [], lastVersionId: 5, projectGrouping: false, versionSortMode: 'manual' } })
    const key = seedLegacyCache(req, false)

    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      throw Error('frozen version must not write: ' + fn)
    })

    const screen = await render(<RequirementWorkflow requirement={req} readOnly />)
    try {
      await expect.element(page.getByText(/不会自动写入云端/)).toBeVisible()
      expect(localStorage.getItem(key)).toBeTruthy()
      expect(rpcMock.mock.calls.every(([fn]) => fn === 'workflow_record_read')).toBe(true)
    } finally { await screen.unmount() }
  })

  it('含敏感信息的个人本地缓存默认不自动上云，用户显式确认后脱敏上传并清理本地缓存', async () => {
    const req = makeRequirement([makeDelivery(42, 0, 'orders-api')])
    const version: Version = { id: 5, name: 'v1', state: 'active', startDate: '', releaseDate: '', description: '', sortOrder: 1, pinned: false, health: 'green' }
    useWorkspace.setState({ data: { versions: [version], requirements: [req], projects: [], lastVersionId: 5, projectGrouping: false, versionSortMode: 'manual' } })
    const key = seedLegacyCache(req, true)

    const savedBodies: string[] = []
    let activeBody = ''
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: Number(!!activeBody), body: activeBody }, error: null }
      if (fn === 'workflow_draft_save' && params.p_expected === 0) {
        activeBody = String(params.p_body)
        return { data: { revision: 1, body: activeBody }, error: null }
      }
      if (fn === 'workflow_history_import') {
        const archive = JSON.parse(String(params.p_body))
        if (archive.job || archive.run.runId || !archive.run.plan.cloud) throw Error('INVALID_ARCHIVE')
        savedBodies.push(String(params.p_body))
        return { data: { archiveId: 7, importedAt: '2026-12-23T00:00:00Z' }, error: null }
      }
      if (fn === 'workflow_history_read' && params.p_key === 'req:77' && savedBodies.length === 1) {
        const row = { archiveId: 7, importedAt: '2026-12-23T00:00:00Z', trusted: false }
        return { data: params.p_archive_id === 7 ? { ...row, body: savedBodies[0] } : [row], error: null }
      }
      throw Error('unexpected RPC: ' + fn)
    })

    const screen = await render(<RequirementWorkflow requirement={req} readOnly={false} />)
    try {
      const btn = page.getByRole('button', { name: '确认脱敏并同步到云端' })
      await expect.element(btn).toBeVisible()
      expect(savedBodies).toHaveLength(0)
      expect(localStorage.getItem(key)).toBeTruthy()

      await btn.click()
      await expect.element(btn).not.toBeInTheDocument()
      expect(savedBodies).toHaveLength(1)
      expect(savedBodies[0]).not.toContain('/Users/alice')
      expect(savedBodies[0]).not.toContain('sk-secret')
      expect(localStorage.getItem(key)).toBeNull()
      await page.getByText('运行记录', { exact: true }).click()
      await page.getByText('只读历史档案', { exact: true }).click()
      await page.getByRole('button', { name: '查看云端历史档案' }).click()
      await page.getByRole('button', { name: /#7/ }).click()
      await expect.element(page.getByText('历史运行', { exact: true })).toBeVisible()
      await expect.element(page.getByText('历史档案不提供交付、测试或验收凭据。')).toBeVisible()
    } finally { await screen.unmount() }
  })
})
