import { expect, it, vi } from 'vitest'
import { VerificationBlock } from '@/lib/collab/verification-block'
import { comment, controlPi, retryComment, send, useCollab } from '@/lib/collab/store'
import type { CollabSession } from '@/lib/collab/types'
import { retryableRevision } from '@/lib/collab/comment-edit'

const { actors, execute, agentControl } = vi.hoisted(() => ({
  actors: [
    { id: 1, kind: 'human', displayName: '产品', enabled: true },
    { id: 2, kind: 'bot', displayName: '主持', botEngine: 'pi', enabled: true },
    ...['需求评审', '稳定性顾问', '研发工程师', '测试工程师'].map((displayName, i) =>
      ({ id: 3 + i, kind: 'bot', displayName, enabled: true })),
  ],
  execute: vi.fn(),
  agentControl: vi.fn(),
}))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1, ensureCurrent: () => {} }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: () => ({ actors }) } }))
vi.mock('@/lib/workspace-store', () => ({
  useWorkspace: { getState: () => ({ data: { requirements: [{
    id: 1, revision: 2, title: '退款', acceptance: '每日对账', projects: [{ projectName: 'api' }, { projectName: 'web' }],
  }], versions: [] } }) },
}))
vi.mock('@/lib/collab/plan', () => ({
  currentMember: () => ({ team: { id: 1, spaceKey: 'team' }, member: actors[0], cloud: false }),
}))
vi.mock('@/lib/collab/runner', () => ({ execute }))
vi.mock('@/lib/collab/milestones', () => ({ mirrorMilestones: async () => {} }))
vi.mock('@/lib/collab/ledger', () => ({}))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { agentControl } }))

function initialize(session: CollabSession) {
  const ledger: NonNullable<ReturnType<typeof useCollab.getState>['ledger']> = {
    confirmExecution: async () => {}, acquire: async () => 'lease', renew: async () => {}, release: async () => {}, offline: () => false,
    conflicts: () => [], resolve: async () => {}, syncError: () => '', list: async () => useCollab.getState().sessions,
    subscribe: () => () => {},
    save: async (s: CollabSession) => ({ ...s, revision: s.revision + 1 }),
  }
  useCollab.setState({ key: 'team', sessions: [session], ledger })
  const current = () => useCollab.getState().sessions[0]
  return current
}

it('重试原批注时保留索引和后续评论，Pi 指令仅发给本机当前执行轮次', async () => {
  const session: CollabSession = {
    id: 's', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, revision: 1, updatedAt: '',
    status: 'blocked', stageIndex: 1, stages: [
      { actorId: 2, slot: 'clarifier', title: '主持' }, { actorId: 1, slot: 'freeze', title: '确认' },
    ],
    gate: { id: 'g', kind: 'question', ownerActorId: 1, reason: '确认范围' },
    messages: [], comments: [], assets: [],
    docs: [{
      id: 'd', kind: 'requirement', title: '需求页', version: 1, actorId: 2, summary: '', createdAt: '',
      markdown: '| R1 | 退款 | 需求原文 | 有效 |', baseline: [{ text: '退款', origin: '需求原文', revisedBy: '' }],
    }],
  }
  const current = initialize(session)
  execute.mockRejectedValueOnce(Error('执行超时'))
  await comment('d', 'R1', '@主持 改成跨日退款')
  expect(current().messages.at(-1)).toMatchObject({ type: 'failed', commentIndex: 0 })
  expect(current().gate?.id).toBe('g')
  const oldRun = current().runId!
  await comment('d', 'R1', '另一条普通批注')
  const original = current().comments
  useCollab.setState({ sessions: [structuredClone(current())] })
  execute.mockImplementationOnce(async (s: CollabSession, _req, _actor, _key, _cloud, update) => {
    expect(s.comments.at(-1)?.text).toBe(original[0].text)
    await expect(controlPi(s.id, oldRun, 'steer', '旧轮次')).rejects.toThrow()
    await expect(controlPi(s.id, s.runId!, 'steer', '尚未启动')).rejects.toThrow('暂不接收')
    update({ seq: 1, type: 'pi.control.ready', runId: s.runId, payload: {}, timestamp: '' })
    await controlPi(s.id, s.runId!, 'steer', '先核对原话')
    await controlPi(s.id, s.runId!, 'follow_up', '补充边界')
    update({ seq: 2, type: 'pi.control.closed', runId: s.runId, payload: {}, timestamp: '' })
    await expect(controlPi(s.id, s.runId!, 'follow_up', '已关闭')).rejects.toThrow('暂不接收')
    return { summary: '已修订', replacement: '跨日退款', unverifiedItems: [] }
  })
  await retryComment('s', 0)
  expect(current().comments).toEqual(original)
  expect(current().docs.at(-1)?.markdown).toContain('R2 | 跨日退款')
  expect(agentControl.mock.calls).toEqual([
    ['team', 's', current().runId, 'steer', '先核对原话'],
    ['team', 's', current().runId, 'follow_up', '补充边界'],
  ])
  await expect(controlPi('s', current().runId!, 'follow_up', '已结束')).rejects.toThrow()
  await expect(retryComment('s', 0)).rejects.toThrow()
})

function interrupted(): CollabSession {
  return {
    id: 's', name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, revision: 3, updatedAt: '',
    status: 'blocked', stageIndex: 1, stages: [
      { actorId: 2, slot: 'clarifier', title: '主持' }, { actorId: 1, slot: 'freeze', title: '确认' },
    ],
    gate: { id: 'g', kind: 'question', ownerActorId: 1, reason: '确认范围' },
    runId: 'interrupted', assets: [],
    messages: [{ type: 'plan', actorId: 2, id: 'attempt', stageIndex: 0, commentIndex: 0, text: '准备修订', createdAt: '' }],
    comments: [{ actorId: 1, docId: 'd', anchor: '1', text: '@主持 修改', createdAt: '' }],
    docs: [{ id: 'd', kind: 'requirement', title: '需求页', version: 1, actorId: 2, summary: '', createdAt: '', markdown: '退款' }],
  }
}

it('刷新后仅有修订计划时，过期租约可重试原批注并保留其他人的新批注', async () => {
  const session = interrupted()
  session.lease = { owner: '产品', stage: '确认', expiresAt: '2000-01-01T00:00:00Z' }
  const current = initialize(session)
  const fresh = structuredClone(session)
  fresh.comments.push({ ...fresh.comments[0], actorId: 3, text: '补充' })
  fresh.revision++
  const ledger = useCollab.getState().ledger!
  ledger.list = async () => [fresh]
  const acquire = vi.spyOn(ledger, 'acquire')
  expect(retryableRevision(session, 0)?.type).toBe('plan')
  execute.mockResolvedValueOnce({ summary: '完成', replacement: '跨日退款', unverifiedItems: [] })
  await retryComment('s', 0)
  expect(acquire).toHaveBeenCalledWith(fresh)
  expect(current().comments).toEqual(fresh.comments)
  expect(current().runId).not.toBe(session.runId)
  expect(current().messages.at(-1)).toMatchObject({ type: 'summary', commentIndex: 0 })
  expect(current().docs.at(-1)?.markdown).toBe('跨日退款')
  expect(retryableRevision(current(), 0)).toBeUndefined()
})

it.each(['活跃租约', '原作者变更', '批注替换', '新尝试', '已完成', '新版文档'])('重试前重新读取发现%s时拒绝执行', async reason => {
  initialize(interrupted())
  const fresh = interrupted()
  if (reason === '活跃租约') fresh.lease = { owner: '产品', stage: '确认', expiresAt: '2099-01-01T00:00:00Z' }
  if (reason === '原作者变更') fresh.comments[0].actorId = 3
  if (reason === '批注替换') fresh.comments[0].text = '其他批注'
  if (reason === '新尝试') fresh.messages.push({ ...fresh.messages[0], id: 'new' })
  if (reason === '已完成') fresh.messages.push({ ...fresh.messages[0], type: 'summary', id: 'new' })
  if (reason === '新版文档') fresh.docs.push({ ...fresh.docs[0], id: 'd2', version: 2 })
  const ledger = useCollab.getState().ledger!
  ledger.list = async () => [fresh]
  const acquire = vi.spyOn(ledger, 'acquire')
  await expect(retryComment('s', 0)).rejects.toThrow()
  expect(acquire).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
})

it('五角色按阶段执行，双仓补证后仍须人工验收，保留独立验证未实测记录', async () => {
  const stages = ['clarifier', 'spec_reviewer', 'freeze', 'sre', 'coder', 'tester', 'review']
    .map((slot, i) => ({ slot, title: slot, actorId: [2, 3, 1, 4, 5, 6, 1][i] }))
  const current = initialize({
    id: 's2', name: '双仓', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, revision: 1, updatedAt: '',
    status: 'running', stageIndex: 0, stages, messages: [], docs: [], comments: [], assets: [],
  })
  const calls: number[] = []
  execute.mockImplementation(async (s: CollabSession, _, actor) => {
    expect(s.stages[s.stageIndex].actorId).toBe(actor.id)
    calls.push(actor.id)
    if (actor.id === 6) throw new VerificationBlock('manual', '需逐仓人工核验 api、web')
    return { summary: actor.displayName + '已核对', unverifiedItems: [], passed: true }
  })
  await send('', 'retry')
  expect(calls).toEqual([2, 3])
  expect(current().gate?.ownerActorId).toBe(1)
  await send('确认需求', 'accept')
  expect(calls).toEqual([2, 3, 4, 5, 6])
  expect(current().messages.filter(m => m.type === 'plan').map(m => m.actorId)).toEqual(calls)
  expect(current().messages.filter(m => ['summary', 'failed'].includes(m.type)).map(m => m.actorId)).toEqual(calls)
  expect(current().gate?.verification).toBe('manual')
  const before = current()
  await expect(send('[1] 接口已验证', 'manualEvidence')).rejects.toThrow('人工核验依据')
  expect(current()).toBe(before)
  await send('[1] 接口已验证\n[2] 对账页面已验证', 'manualEvidence')
  expect(current().gate?.kind).toBe('acceptance')
  await send('验收通过', 'accept')
  expect(current().status).toBe('completed')
  expect(current().docs.map(doc => doc.kind)).toEqual(['requirement', 'plan', 'report'])
  expect(current().docs.at(-1)?.markdown).toContain('未实测')
  expect(current().messages.some(m => m.type === 'human' && m.text.includes('未计入自动实测'))).toBe(true)
  expect(calls).toHaveLength(5)
})
