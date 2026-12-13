import { beforeEach, describe, expect, it } from 'vitest'
import { isTeamAdminRole, useTeamStore } from '../../lib/cloud/team-store'
import { BOT_ROLE_PRESETS, sanitizeIssuePrefix } from '../../lib/cloud/workflow-templates'

function installMemoryStorage(): void {
  const map = new Map<string, string>()
  const storage: Storage = {
    get length() { return map.size },
    clear() { map.clear() },
    getItem(key: string) { return map.get(key) ?? null },
    key(index: number) { return [...map.keys()][index] ?? null },
    removeItem(key: string) { map.delete(key) },
    setItem(key: string, value: string) { map.set(key, String(value)) },
  }
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
    writable: true,
  })
}

describe('sanitizeIssuePrefix', () => {
  it('normalizes valid prefixes and rejects leading digits or empty input', () => {
    expect(sanitizeIssuePrefix(' pay ')).toBe('PAY')
    expect(sanitizeIssuePrefix('feat-12')).toBe('FEAT12')
    expect(sanitizeIssuePrefix('very-long-prefix-999')).toBe('VERYLONG')
    expect(sanitizeIssuePrefix('123pay')).toBe('RM')
    expect(sanitizeIssuePrefix('---')).toBe('RM')
  })
})

describe('useTeamStore (local mode)', () => {
  beforeEach(() => {
    installMemoryStorage()
    useTeamStore.setState({
      initialized: false,
      cloudConfigured: false,
      user: null,
      teams: [],
      activeTeamId: 1,
      actors: [],
      squads: [],
      workflows: [],
      invites: [],
      busy: false,
      error: '',
    })
  })

  it('bootstraps starter team, 3 bots, and workflow with non-deletable trigger', async () => {
    await useTeamStore.getState().bootstrap()
    const state = useTeamStore.getState()
    expect(state.initialized).toBe(true)
    expect(state.teams).toHaveLength(1)
    expect(state.teams[0]?.name).toBe('个人研发空间')
    expect(state.actors.filter(a => a.kind === 'bot')).toHaveLength(3)
    expect(state.squads).toHaveLength(1)
    expect(state.squads[0]?.actorIds).toHaveLength(4)
    expect(state.workflows).toHaveLength(1)
    const trigger = state.workflows[0]?.nodes.find(n => n.data.kind === 'trigger')
    expect(trigger?.deletable).toBe(false)
  })

  it('creates an isolated team with sanitized prefix and switches active team', async () => {
    await useTeamStore.getState().bootstrap()
    const newId = await useTeamStore.getState().createTeam('交易前端组', 'pay-01')
    const state = useTeamStore.getState()
    expect(state.activeTeamId).toBe(newId)
    expect(state.teams.find(t => t.id === newId)?.issuePrefix).toBe('PAY01')

    const fallbackId = await useTeamStore.getState().createTeam('数字前缀团队', '99team')
    expect(useTeamStore.getState().teams.find(t => t.id === fallbackId)?.issuePrefix).toBe('RM')
  })

  it('cleans up dangling invites and workflow botActorId references when removing actors', async () => {
    await useTeamStore.getState().bootstrap()
    await useTeamStore.getState().addPlaceholderMember('张三', 'zhangsan@example.com')
    const zhang = useTeamStore.getState().actors.find(a => a.displayName === '张三')
    expect(zhang).toBeDefined()

    const invite = await useTeamStore.getState().createInvite('member', zhang!.id)
    expect(useTeamStore.getState().invites).toHaveLength(1)
    expect(invite.targetName).toBe('张三')

    await useTeamStore.getState().removeActor(zhang!.id)
    expect(useTeamStore.getState().actors.some(a => a.id === zhang!.id)).toBe(false)
    expect(useTeamStore.getState().invites).toHaveLength(0)

    const coder = useTeamStore.getState().actors.find(a => a.botRole === 'coder')
    expect(coder).toBeDefined()
    await useTeamStore.getState().removeActor(coder!.id)
    const coderNode = useTeamStore.getState().workflows[0]?.nodes.find(n => n.id === 'node-coder')
    expect(coderNode?.data.botActorId).toBeUndefined()
  })

  it('creates, updates, toggles bots and saves workflows', async () => {
    await useTeamStore.getState().bootstrap()
    const teamId = useTeamStore.getState().activeTeamId

    await useTeamStore.getState().saveBot({
      teamId,
      displayName: '安全审查 Bot',
      botRole: 'custom',
      botEngine: 'claude',
      botPrompt: '',
      triggerMode: 'auto',
      enabled: true,
    })
    const createdBot = useTeamStore.getState().actors.find(a => a.displayName === '安全审查 Bot')
    expect(createdBot?.botPrompt).toBe(BOT_ROLE_PRESETS.custom.defaultPrompt)

    await useTeamStore.getState().toggleBot(createdBot!.id, false)
    expect(useTeamStore.getState().actors.find(a => a.id === createdBot!.id)?.enabled).toBe(false)

    const createdWf = await useTeamStore.getState().createWorkflow('移动端发布流', '真机回归验收')
    expect(createdWf.isDefault).toBe(false)
    expect(useTeamStore.getState().workflows.map(w => w.id)).toHaveLength(2)
    expect(new Set(useTeamStore.getState().workflows.map(w => w.id)).size).toBe(2)
    await useTeamStore.getState().saveWorkflow({ ...createdWf, description: '更新说明' })
    expect(useTeamStore.getState().workflows.find(w => w.id === createdWf.id)?.description).toBe('更新说明')
  })

  it('supports many-to-many atomic squads and cascades actor removal from squads', async () => {
    await useTeamStore.getState().bootstrap()
    const teamId = useTeamStore.getState().activeTeamId
    const owner = useTeamStore.getState().actors.find(a => a.kind === 'human')!
    const coder = useTeamStore.getState().actors.find(a => a.botRole === 'coder')!

    const squadId = await useTeamStore.getState().saveSquad({
      teamId,
      name: '支付前端组',
      issuePrefix: 'pay',
      description: '支付结算链路',
      defaultWorkflowId: useTeamStore.getState().workflows[0]?.id,
      actorIds: [owner.id, coder.id],
    })
    let squad = useTeamStore.getState().squads.find(s => s.id === squadId)
    expect(squad?.issuePrefix).toBe('PAY')
    expect(squad?.actorIds).toEqual([owner.id, coder.id])

    await useTeamStore.getState().toggleSquadActor(squadId, coder.id)
    squad = useTeamStore.getState().squads.find(s => s.id === squadId)
    expect(squad?.actorIds).toEqual([owner.id])

    await useTeamStore.getState().addPlaceholderMember('李四', 'lisi@example.com', [squadId])
    const lisi = useTeamStore.getState().actors.find(a => a.displayName === '李四')!
    expect(useTeamStore.getState().squads.find(s => s.id === squadId)?.actorIds).toContain(lisi.id)

    await useTeamStore.getState().removeActor(lisi.id)
    expect(useTeamStore.getState().squads.find(s => s.id === squadId)?.actorIds).not.toContain(lisi.id)
  })

  it('evaluates admin roles accurately', () => {
    expect(isTeamAdminRole('owner')).toBe(true)
    expect(isTeamAdminRole('admin')).toBe(true)
    expect(isTeamAdminRole('member')).toBe(false)
    expect(isTeamAdminRole(undefined)).toBe(false)
  })
})
