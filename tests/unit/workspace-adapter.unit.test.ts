import { beforeEach, describe, expect, it } from 'vitest'
import { capturePendingInviteFromUrl, clearPendingInvite } from '@/lib/cloud/invite-session'
import { useTeamStore } from '@/lib/cloud/team-store'
import { WorkspaceAdapter } from '@/lib/workspace-adapter'

function installWebGlobals(initialUrl = 'https://railmark.example.com/'): {
  localMap: Map<string, string>
  sessionMap: Map<string, string>
  getHref: () => string
} {
  const localMap = new Map<string, string>()
  const sessionMap = new Map<string, string>()
  let href = initialUrl

  const makeStorage = (map: Map<string, string>): Storage => ({
    get length() { return map.size },
    clear() { map.clear() },
    getItem(key: string) { return map.get(key) ?? null },
    key(index: number) { return [...map.keys()][index] ?? null },
    removeItem(key: string) { map.delete(key) },
    setItem(key: string, value: string) { map.set(key, String(value)) },
  })

  Object.defineProperty(globalThis, 'window', {
    value: {
      location: { get href() { return href } },
      history: {
        replaceState(_data: unknown, _unused: string, nextUrl?: string | URL | null) {
          if (typeof nextUrl === 'string') {
            href = new URL(nextUrl, 'https://railmark.example.com').toString()
          }
        },
      },
      localStorage: makeStorage(localMap),
      sessionStorage: makeStorage(sessionMap),
    },
    configurable: true,
    writable: true,
  })
  return { localMap, sessionMap, getHref: () => href }
}

describe('WorkspaceAdapter (web fallback mode)', () => {
  beforeEach(() => {
    installWebGlobals()
    useTeamStore.setState({
      initialized: true,
      cloudConfigured: false,
      user: null,
      teams: [{ id: 1, name: '个人研发空间', issuePrefix: 'RM', role: 'owner', source: 'local' }],
      activeTeamId: 1,
    })
  })

  it('loads workspace without MyGo runtime and supports full CRUD', async () => {
    const initial = await WorkspaceAdapter.loadWorkspace()
    expect(initial.versions).toEqual([])
    expect(initial.requirements).toEqual([])

    const vId = await WorkspaceAdapter.saveVersion({
      id: 0,
      name: '1.0.0',
      state: 'open',
      startDate: '',
      releaseDate: '',
      description: 'Web Preview',
      sortOrder: 0,
      pinned: false,
      health: 'on_track',
    })
    expect(vId).toBeGreaterThan(0)

    const rId = await WorkspaceAdapter.saveRequirement({
      id: 0,
      versionId: vId,
      parentId: 0,
      title: '支持云端多团队协同',
      category: 'business',
      direction: '',
      state: 'todo',
      priority: 'high',
      assignee: '张三',
      labels: ['cloud'],
      squadId: 0,
      workflowId: 0,
      background: '',
      implementation: '',
      scope: '',
      acceptance: '',
      sourceUrl: '',
      projects: [],
    })
    expect(rId).toBeGreaterThan(0)

    let ws = await WorkspaceAdapter.quickCreateSubIssue(rId, '拆分子任务 A', 'medium', '编码 Bot', undefined, 1)
    expect(ws.requirements).toHaveLength(2)
    await expect(WorkspaceAdapter.quickCreateSubIssue(rId, '过期父修订', 'low', '', undefined, 1)).rejects.toThrow(/冲突/)

    const parent = ws.requirements.find(r => r.id === rId)!
    const child = ws.requirements.find(r => r.parentId === rId)!
    await expect(WorkspaceAdapter.updateRequirementState(parent.id, 'in_progress', 1)).rejects.toThrow(/冲突/)
    ws = await WorkspaceAdapter.updateRequirementState(parent.id, 'in_progress', parent.revision!)
    const updatedParent = ws.requirements.find(r => r.id === rId)!
    expect(updatedParent.state).toBe('in_progress')

    const v0 = ws.versions[0]!
    ws = await WorkspaceAdapter.pinVersion(v0.id, true, v0.revision!)
    await expect(WorkspaceAdapter.updateVersionHealth(v0.id, 'at_risk', v0.revision!)).rejects.toThrow(/冲突/)
    ws = await WorkspaceAdapter.updateVersionHealth(v0.id, 'at_risk', ws.versions[0]!.revision!)
    expect(ws.versions[0]!.health).toBe('at_risk')

    await WorkspaceAdapter.addNote(rId, '完成云端原型联调')
    const logs = await WorkspaceAdapter.loadLogs(rId)
    expect(logs).toHaveLength(1)
    expect(logs[0]?.text).toBe('完成云端原型联调')

    await expect(WorkspaceAdapter.deleteVersion(ws.versions[0]!, 2)).rejects.toThrow('非空')
    await expect(WorkspaceAdapter.deleteRequirement(rId, 1, 0, updatedParent.revision!)).rejects.toThrow('子任务')
    await expect(WorkspaceAdapter.deleteRequirement(child.id, 0, 0, 99)).rejects.toThrow(/冲突/)
    await WorkspaceAdapter.deleteRequirement(child.id, 0, 0, child.revision!)
    await WorkspaceAdapter.deleteRequirement(rId, 1, 0, updatedParent.revision!)
    ws = await WorkspaceAdapter.deleteVersion(ws.versions[0]!, 0)
    expect(ws.versions).toHaveLength(0)
    expect(ws.requirements).toHaveLength(0)
  })
})

describe('invite-session helpers', () => {
  it('captures ?invite= token, strips query string, persists across OAuth, and clears cleanly', () => {
    const env = installWebGlobals('https://railmark.example.com/?invite=tok_abc123&tab=1')
    expect(capturePendingInviteFromUrl()).toBe('tok_abc123')
    expect(env.sessionMap.get('railmark.pending_invite.v1')).toBe('tok_abc123')
    expect(env.getHref()).toBe('https://railmark.example.com/?tab=1')

    expect(capturePendingInviteFromUrl()).toBe('tok_abc123')
    clearPendingInvite()
    expect(capturePendingInviteFromUrl()).toBe('')
  })
})

it('keeps the original workspace in team one and starts team two empty', async () => {
  const { localMap } = installWebGlobals()
  localMap.set('railmark.web_workspace.v1', JSON.stringify({ versions: [{ id: 7, name: 'V1' }] }))
  useTeamStore.setState({ activeTeamId: 2 })
  expect((await WorkspaceAdapter.loadWorkspace()).versions).toEqual([])
  useTeamStore.setState({ activeTeamId: 1 })
  expect((await WorkspaceAdapter.loadWorkspace()).versions[0].name).toBe('V1')
})

it('reads a pre-fix SQLite planning payload without losing populated or empty collections', async () => {
  const { Desk } = await import('@/lib/mygo')
  const { vi } = await import('vitest')
  const { desktopRead } = await import('@/lib/planning/desktop')
  vi.spyOn(Desk, 'selectSpace').mockResolvedValue()
  vi.spyOn(Desk, 'readPlanning').mockResolvedValue(JSON.stringify({
    requirements:[{id:1,businessLineId:12}],versions:[],projects:[],
    planning:{revision:9,lines:JSON.stringify([{id:12,name:'支付'}]),goals:'[]',assignments:'[]',handoffs:'[]',profiles:'{}'},
  }))
  const result = await desktopRead()
  expect(result.requirements[0].direction).toBe('支付')
  expect(result.planning).toMatchObject({revision:9,lines:[{id:12,name:'支付'}],goals:[],assignments:[],handoffs:[]})
})
