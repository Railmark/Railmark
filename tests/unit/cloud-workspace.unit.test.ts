import { beforeEach, describe, expect, it, vi } from 'vitest'

const supabaseState = vi.hoisted(() => ({
  client: null as unknown,
}))

vi.mock('../../lib/cloud/supabase-client', () => ({
  isSupabaseConfigured: () => true,
  getSupabase: () => supabaseState.client,
  mapAuthUser: () => null,
}))

import { useTeamStore } from '../../lib/cloud/team-store'
import { reorderCloudVersions, saveCloudRequirement, saveCloudVersion } from '../../lib/cloud/workspace-repository'
import { checkRelease } from '../../lib/release-check'
import { WorkspaceAdapter } from '../../lib/workspace-adapter'
import { useWorkspace } from '../../lib/workspace-store'

function installStorage(): void {
  const localMap = new Map<string, string>()
  const makeStorage = (map: Map<string, string>): Storage => ({
    get length() { return map.size },
    clear() { map.clear() },
    getItem(key: string) { return map.get(key) ?? null },
    key(index: number) { return [...map.keys()][index] ?? null },
    removeItem(key: string) { map.delete(key) },
    setItem(key: string, value: string) { map.set(key, String(value)) },
  })
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: makeStorage(localMap), sessionStorage: makeStorage(new Map()) },
    configurable: true,
    writable: true,
  })
}

describe('Web project CRUD, stale view reset, and release check guard', () => {
  beforeEach(() => {
    installStorage()
    useTeamStore.setState({
      initialized: true,
      cloudConfigured: false,
      user: null,
      teams: [{ id: 1, name: '个人研发空间', issuePrefix: 'RM', role: 'owner', source: 'local' }],
      activeTeamId: 1,
    })
    useWorkspace.setState({
      data: null,
      error: '',
      versionId: 0,
      requirementId: 0,
      projectId: 0,
      newRequirementId: 0,
      view: 'dashboard',
      lastTeamView: 'team-squads',
      git: undefined,
    })
  })

  it('creates and updates web projects and guards removeDirectory', async () => {
    const projectId = await WorkspaceAdapter.createProject({
      name: 'railmark-web',
      remote: 'git@github.com:org/railmark-web.git',
      defaultGroup: 'frontend',
      defaultBaseBranch: 'main',
      branchPrefix: 'feat/',
      verifyCommand: 'npm run ci',
    })
    await WorkspaceAdapter.saveProjectSettings(projectId, {
      name: 'railmark-web-v2',
      defaultGroup: 'backend',
      defaultBaseBranch: 'master',
      branchPrefix: 'fix/',
      verifyCommand: 'go test ./...',
    })
    const ws = await WorkspaceAdapter.loadWorkspace()
    expect(ws.projects).toHaveLength(1)
    expect(ws.projects[0]?.name).toBe('railmark-web-v2')
    expect(ws.projects[0]?.directories[0]?.remote).toBe('git@github.com:org/railmark-web.git')
    await expect(WorkspaceAdapter.removeDirectory(projectId)).rejects.toThrow('请直接移除项目')
  })

  it('resets stale requirement/project/version views when reload() loads another workspace', async () => {
    useWorkspace.setState({
      view: 'requirement',
      versionId: 999,
      requirementId: 888,
      git: { directoryId: 777, name: 'old', path: '/tmp/old' },
    })
    await useWorkspace.getState().reload()
    expect(useWorkspace.getState().view).toBe('dashboard')
    expect(useWorkspace.getState().requirementId).toBe(0)
    expect(useWorkspace.getState().git).toBeUndefined()

    useWorkspace.setState({ view: 'project', projectId: 666 })
    await useWorkspace.getState().reload()
    expect(useWorkspace.getState().view).toBe('projects')
    expect(useWorkspace.getState().projectId).toBe(0)
  })

  it('skips MyGo Git overview inside checkRelease() when local git is unavailable', async () => {
    const facts = await checkRelease(1, [{
      id: 1,
      versionId: 1,
      key: 'RM-1',
      parentId: 0,
      title: 'Web requirement',
      category: 'business',
      direction: '',
      state: 'done',
      priority: 'none',
      assignee: '',
      labels: [],
      sortOrder: 1,
      background: '',
      implementation: '',
      scope: '',
      acceptance: '',
      sourceUrl: '',
      updatedAt: '',
      latestLog: '',
      projects: [{
        directoryId: 10,
        projectId: 10,
        projectName: 'web-repo',
        path: '云端仓库',
        group: 'frontend',
        state: 'todo',
        branch: '',
        baseBranch: '',
        pushTarget: '',
        conflicts: [],
      }],
    }])
    expect(facts.gitError).toBe('')
    expect(facts.doneButUndelivered).toBe(1)
  })
})

describe('Cloud repository error propagation & delivery sync', () => {
  it('propagates errors in reorderCloudVersions and maps duplicate version names', async () => {
    supabaseState.client = {
      from() {
        return {
          update: () => ({ eq: () => ({ eq: async () => ({ error: new Error('network down') }) }) }),
          select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: [{ sort_order: 2 }] }) }) }) }),
          insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: '23505', message: 'dup' } }) }) }),
        }
      },
    }
    await expect(reorderCloudVersions(1, [{ id: 10, state: 'open' }])).rejects.toThrow('network down')
    await expect(saveCloudVersion(1, {
      id: 0, name: '1.0.0', state: 'open', startDate: '', releaseDate: '', description: '', sortOrder: 0, pinned: false, health: 'on_track',
    })).rejects.toThrow('版本名称已存在')
  })

  it('deduplicates deliveries, upserts cleanly, deletes stale rows, and persists assignee_actor_id', async () => {
    const insertedReq: unknown[] = []
    const upsertedDeliveries: unknown[] = []
    const deletedDeliveryIds: number[][] = []
    supabaseState.client = {
      rpc: async () => ({ data: 'RM-9', error: null }),
      from(table: string) {
        if (table === 'requirements') {
          return {
            insert(payload: unknown) {
              insertedReq.push(payload)
              return { select: () => ({ single: async () => ({ data: { id: 55 }, error: null }) }) }
            },
          }
        }
        return {
          async upsert(rows: unknown[]) {
            upsertedDeliveries.push(rows)
            return { error: null }
          },
          select() {
            return {
              eq: () => ({
                eq: async () => ({
                  data: [
                    { id: 1, project_id: 7, group_name: 'frontend' },
                    { id: 2, project_id: 99, group_name: 'backend' },
                  ],
                  error: null,
                }),
              }),
            }
          },
          delete() {
            return {
              eq: () => ({
                in: async (_col: string, ids: number[]) => {
                  deletedDeliveryIds.push(ids)
                  return { error: null }
                },
              }),
            }
          },
        }
      },
    }

    const reqId = await saveCloudRequirement(1, {
      id: 0,
      versionId: 3,
      parentId: 0,
      title: 'Cloud Task',
      category: 'business',
      direction: '',
      state: 'todo',
      priority: 'high',
      assignee: '编码 Bot',
      labels: [],
      background: '',
      implementation: '',
      scope: '',
      acceptance: '',
      sourceUrl: '',
      projects: [
        { directoryId: 7, projectId: 7, projectName: 'A', path: '', group: 'frontend', state: 'todo', branch: 'feat/a', baseBranch: 'main', pushTarget: '' },
        { directoryId: 8, projectId: 7, projectName: 'A', path: '', group: 'frontend', state: 'todo', branch: 'feat/dup', baseBranch: 'main', pushTarget: '' },
      ],
    }, 102)

    expect(reqId).toBe(55)
    expect((insertedReq[0] as Record<string, unknown>).assignee_actor_id).toBe(102)
    expect(upsertedDeliveries[0]).toHaveLength(1)
    expect(deletedDeliveryIds[0]).toEqual([2])
  })
})
