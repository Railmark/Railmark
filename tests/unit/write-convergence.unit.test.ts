import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useTeamStore } from '@/lib/cloud/team-store'
import * as supabaseClient from '@/lib/cloud/supabase-client'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'

function installWebStorage() {
  const local = new Map<string, string>()
  const session = new Map<string, string>()
  const make = (map: Map<string, string>): Storage => ({
    get length() { return map.size },
    clear() { map.clear() },
    getItem(k: string) { return map.get(k) ?? null },
    key(i: number) { return [...map.keys()][i] ?? null },
    removeItem(k: string) { map.delete(k) },
    setItem(k: string, v: string) { map.set(k, String(v)) },
  })
  Object.defineProperty(globalThis, 'window', {
    value: { location: { href: 'https://railmark.test/' }, localStorage: make(local), sessionStorage: make(session) },
    configurable: true,
    writable: true,
  })
}

const baseReq = {
  id: 0, versionId: 0, parentId: 0, title: '支付限流', category: 'business', direction: '',
  state: 'todo', priority: 'medium', assignee: '', labels: [] as string[], squadId: 0, workflowId: 0,
  background: '', implementation: '', scope: '', acceptance: '', sourceUrl: '', projects: [],
}

describe('Phase 1-C write-path convergence', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    installWebStorage()
    useTeamStore.setState({
      initialized: true,
      cloudConfigured: false,
      user: null,
      teams: [
        { id: 1, name: '空间 A', issuePrefix: 'RM', role: 'owner', source: 'local' },
        { id: 2, name: '空间 B', issuePrefix: 'RM', role: 'owner', source: 'local' },
      ],
      actors: [{ id: 1, teamId: 1, kind: 'human', displayName: '管理员', enabled: true, role: 'owner' }],
      activeTeamId: 1,
    })
  })

  it('enforces entity revision, delivery existence, canceled parent guard, and plan-backed version updates in web mode', async () => {
    const vId = await WorkspaceAdapter.saveVersion({
      id: 0, name: 'v1.0', state: 'open', startDate: '', releaseDate: '', description: '', sortOrder: 0, pinned: false, health: 'on_track',
    })
    const pId = await WorkspaceAdapter.createProject({
      name: 'WebApp', defaultGroup: 'frontend', defaultBaseBranch: 'main', branchPrefix: 'feat/', verifyCommand: '',
    })
    const rId = await WorkspaceAdapter.saveRequirement({
      ...baseReq, versionId: vId,
      projects: [{ directoryId: 0, projectId: pId, projectName: 'WebApp', path: 'WebApp', group: 'frontend', state: 'todo', branch: 'feat/a', baseBranch: 'main', pushTarget: '' }],
    })

    // Delivery update enforces revision and rejects missing delivery.
    let ws = await WorkspaceAdapter.loadWorkspace()
    const delivery = ws.requirements[0]!.projects[0]!
    await expect(WorkspaceAdapter.updateDeliveryField(rId, delivery, 'branch', 'feat/b', 99)).rejects.toThrow(/冲突/)
    await expect(WorkspaceAdapter.updateDeliveryField(rId, { ...delivery, group: 'backend' }, 'branch', 'feat/b', 1)).rejects.toThrow(/绑定已变化/)
    ws = await WorkspaceAdapter.updateDeliveryField(rId, delivery, 'branch', 'feat/b', 1)
    expect(ws.requirements[0]!.projects[0]!.branch).toBe('feat/b')
    expect(ws.requirements[0]!.revision).toBe(2)

    // saveVersion update with planning revision routes through plan() and rejects stale planning revision.
    const planRev = ws.planning!.revision
    await expect(WorkspaceAdapter.saveVersion({ ...ws.versions[0]!, name: 'v1.1' }, planRev - 1)).rejects.toThrow(/冲突/)
    await WorkspaceAdapter.saveVersion({ ...ws.versions[0]!, name: 'v1.1' }, planRev)
    ws = await WorkspaceAdapter.loadWorkspace()
    expect(ws.versions[0]!.name).toBe('v1.1')

    // Canceled parent blocks sub-issue creation.
    ws = await WorkspaceAdapter.updateRequirementState(rId, 'canceled', ws.requirements[0]!.revision!)
    await expect(WorkspaceAdapter.quickCreateSubIssue(rId, '取消态子任务', 'none', '', undefined, ws.requirements[0]!.revision!)).rejects.toThrow(/取消/)

    // Released version blocks pin and health updates.
    ws = await WorkspaceAdapter.reorderVersions([{ id: vId, state: 'released' }], ws.planning!.revision)
    const vRel = ws.versions[0]!
    await expect(WorkspaceAdapter.pinVersion(vId, true, vRel.revision!)).rejects.toThrow(/重新打开/)
    await expect(WorkspaceAdapter.updateVersionHealth(vId, 'at_risk', vRel.revision!)).rejects.toThrow(/重新打开/)

    // Web project removal rejects in-use projects; project reorder rejects mismatched or duplicate IDs.
    await expect(WorkspaceAdapter.removeProject(pId)).rejects.toThrow(/仍有需求在用/)
    const p2 = await WorkspaceAdapter.createProject({
      name: 'API', defaultGroup: 'backend', defaultBaseBranch: 'main', branchPrefix: 'feat/', verifyCommand: '',
    })
    await expect(WorkspaceAdapter.reorderProjects([pId])).rejects.toThrow(/项目列表已变化/)
    await expect(WorkspaceAdapter.reorderProjects([pId, pId])).rejects.toThrow(/项目列表已变化/)
    await WorkspaceAdapter.reorderProjects([p2, pId])
    await WorkspaceAdapter.removeProject(p2)
    ws = await WorkspaceAdapter.loadWorkspace()
    expect(ws.projects.map(p => p.id)).toEqual([pId])
  })

  it('aborts in-flight cloud writes when active team switches mid-request and forwards revisions to workspace_command', async () => {
    useTeamStore.setState({
      cloudConfigured: true,
      user: { id: 'user-1', name: 'A', email: 'a@test.local' },
      teams: [
        { id: 10, name: '云团队 A', issuePrefix: 'RM', role: 'owner', source: 'cloud' },
        { id: 20, name: '云团队 B', issuePrefix: 'RM', role: 'owner', source: 'cloud' },
      ],
      actors: [{ id: 101, teamId: 10, userId: 'user-1', kind: 'human', displayName: 'A', enabled: true, role: 'owner' }],
      activeTeamId: 10,
    })

    const calls: Array<{ fn: string, args: Record<string, unknown> }> = []
    const { promise: pendingRpc, resolve: releaseRpc } = Promise.withResolvers<void>()
    const { promise: pendingLogs, resolve: releaseLogs } = Promise.withResolvers<void>()
    const mockClient = {
      rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args })
        const cmd = args.p_cmd
        if (fn === 'workspace_command' && typeof cmd === 'object' && cmd !== null && 'kind' in cmd && cmd.kind === 'issue') {
          await pendingRpc
          return { data: 55, error: null }
        }
        return { data: 1, error: null }
      }),
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: async () => {
                await pendingLogs
                return { data: [], error: null }
              },
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient // minimal rpc/from stub for cloud adapter unit test
    vi.spyOn(supabaseClient, 'getSupabase').mockReturnValue(mockClient)

    // Atomic project reorder and guarded removal both go through workspace_command.
    await WorkspaceAdapter.reorderProjects([3, 1, 2])
    expect(calls[0]).toMatchObject({
      fn: 'workspace_command',
      args: { p_team_id: 10, p_cmd: { kind: 'reorderProjects', ids: [3, 1, 2] } },
    })
    await WorkspaceAdapter.removeProject(3)
    expect(calls[1]).toMatchObject({
      fn: 'workspace_command',
      args: { p_team_id: 10, p_cmd: { kind: 'removeProject', id: 3 } },
    })

    // Switching team while saveRequirement is in flight causes guardedWrite to reject with scope error.
    const inflight = WorkspaceAdapter.saveRequirement({ ...baseReq, id: 55, revision: 4 }, 'idem-key-1')
    useTeamStore.setState({ activeTeamId: 20 })
    releaseRpc()
    await expect(inflight).rejects.toThrow(/工作区已切换/)
    expect(calls[2]).toMatchObject({
      fn: 'workspace_command',
      args: { p_team_id: 10, p_key: 'idem-key-1', p_cmd: { kind: 'issue', input: { id: 55, revision: 4 } } },
    })

    // Switching team while loadLogs is in flight rejects stale logs.
    const inflightLogs = WorkspaceAdapter.loadLogs(55)
    useTeamStore.setState({ activeTeamId: 10 })
    releaseLogs()
    await expect(inflightLogs).rejects.toThrow(/工作区已切换/)
  })
})
