import { beforeEach, expect, it, vi } from 'vitest'
import { answerQuestions, consult, send, useCollab } from '@/lib/collab/store'
import { consultationContext, isConsultationCanceled, isConsultationCancellation, pendingConsultation, remaining } from '@/lib/collab/consultation'
import { groupRecords } from '@/lib/collab/group-records'
import { hasSubmission } from '@/lib/collab/submission-receipt'
import type { CollabMessage, CollabSession } from '@/lib/collab/types'

const { actors, execute, batchLimit } = vi.hoisted(() => ({
  actors: [
    { id: 1, kind: 'human', displayName: '产品', enabled: true },
    ...['需求主持', '需求评审', '稳定性顾问', '研发工程师', '测试工程师'].map((displayName, i) =>
      ({ id: 2 + i, kind: 'bot', displayName, enabled: true })),
  ],
  execute: vi.fn(),
  batchLimit: vi.fn(),
}))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'team', generation: () => 1, ensureCurrent: () => {} }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: () => ({ actors }) } }))
vi.mock('@/lib/workspace-store', () => ({
  useWorkspace: { getState: () => ({ data: { requirements: [{
    id: 1, key: 'RM-1', revision: 1, title: '退款', acceptance: '当天退款可查询', projects: [], productActorId: 1,
  }], versions: [] } }) },
}))
vi.mock('@/lib/collab/plan', () => ({
  currentMember: () => ({ team: { id: 1, spaceKey: 'team' }, member: actors[0], cloud: false }),
}))
vi.mock('@/lib/collab/runner', () => ({ execute }))
vi.mock('@/lib/collab/batch-limit', () => ({ batchLimit }))
vi.mock('@/lib/collab/milestones', () => ({ mirrorMilestones: async () => {} }))
vi.mock('@/lib/collab/ledger', () => ({}))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { agentControl: vi.fn().mockResolvedValue(undefined) } }))

const current = () => useCollab.getState().sessions[0]
const calls = () => execute.mock.calls.map(call => call[2].id)
const outcome = { summary: '核对完成', unverifiedItems: [], passed: true }
const retry = () => send('', 'retry')
const sessionId = 'refund'
const confirm = () => send('确认需求', 'accept')

beforeEach(() => {
  const stages = ['clarifier', 'spec_reviewer', 'freeze', 'sre', 'coder', 'tester', 'review']
    .map((slot, i) => ({ slot, title: slot, actorId: [2, 3, 1, 4, 5, 6, 1][i] }))
  const session: CollabSession = {
    id: sessionId, name: '退款', requirementId: 1, requirementKey: 'RM-1', workflowId: 7, revision: 1, updatedAt: '',
    status: 'running', stageIndex: 0, stages, messages: [], docs: [], comments: [], assets: [],
  }
  const ledger: NonNullable<ReturnType<typeof useCollab.getState>['ledger']> = {
    confirmExecution: async () => {}, acquire: async () => 'lease', renew: async () => {}, release: async () => {},
    offline: () => false, conflicts: () => [], resolve: async () => {}, syncError: () => '',
    list: async () => useCollab.getState().sessions, subscribe: () => () => {},
    save: async (s: CollabSession) => structuredClone({ ...s, revision: s.revision + 1 }),
  }
  useCollab.setState({ key: 'team', id: sessionId, sessions: [session], ledger })
  batchLimit.mockReset().mockReturnValue(0)
  execute.mockReset().mockResolvedValue(outcome)
})

it('只收到本轮已写入的人工操作，未保存的失败与后续执行失败分开处理', async () => {
  await retry()
  const saved = vi.fn()
  const ledger = useCollab.getState().ledger!
  vi.spyOn(ledger, 'save').mockRejectedValueOnce(Error('写入失败'))
  await expect(send('确认需求', 'accept', undefined, saved)).rejects.toThrow('写入失败')
  expect(saved).not.toHaveBeenCalled()
  execute.mockRejectedValueOnce(Error('执行失败'))
  await send('确认需求', 'accept', undefined, saved)
  const decision = current().messages.find(m => m.text === '确认需求')!
  expect(saved).toHaveBeenCalledExactlyOnceWith(decision.id)
  expect(current().status).toBe('failed')
  expect(hasSubmission(current(), 1, decision.id)).toBe(true)
  expect(hasSubmission(current(), 2, decision.id)).toBe(false)
  expect(hasSubmission(current(), 1, 'unknown')).toBe(false)
  expect(hasSubmission(current(), 1, current().messages.at(-1)!.id)).toBe(false)
})

it('题单仅在门禁解除后回执，旧答复和其他消息不能替代当前操作', async () => {
  execute.mockResolvedValueOnce({ ...outcome, questions: [
    { id: 'a', question: '范围' }, { id: 'b', question: '时间', dependsOn: ['a'] },
  ] })
  await retry()
  const gateId = current().gate!.id
  const saved = vi.fn()
  await answerQuestions(sessionId, gateId, [{ id: 'a', answer: '全部' }], saved)
  expect(saved).not.toHaveBeenCalled()
  await answerQuestions(sessionId, gateId, [{ id: 'b', answer: '明天' }], saved)
  const answer = current().messages.findLast(m => m.answerTo === gateId)!
  expect(saved).toHaveBeenCalledExactlyOnceWith(answer.id)
  expect(hasSubmission(current(), 1, answer.id, gateId)).toBe(true)
  expect(hasSubmission(current(), 1, answer.id, 'other')).toBe(false)
  expect(hasSubmission(current(), 1, answer.id)).toBe(false)
  const messages = current().messages.map(m => m.id === answer.id ? { ...m, id: 'unrelated' } : m)
  expect(hasSubmission({ ...current(), messages }, 1, answer.id, gateId)).toBe(false)
})

it('回执显示异常不干扰流程，普通咨询记录不产生操作回执', async () => {
  await retry()
  await consult(sessionId, '@需求评审 核对范围')
  const opening = current().messages.find(m => m.type === 'human' && m.consultationId)!
  expect(hasSubmission(current(), 1, opening.id)).toBe(false)
  await send('确认需求', 'accept', undefined, () => { throw Error('回执显示错误') })
  expect(current().gate?.kind).toBe('acceptance')
})

it('主持分批澄清，重开后续答，评审补问回主持并按新版重新确认', async () => {
  execute.mockResolvedValueOnce({ ...outcome, questions: [
    { id: 'scope', question: '是否支持跨日退款？', options: ['支持', '不支持'] },
    { id: 'days', question: '允许多少天？', when: { id: 'scope', option: '支持' } },
    { id: 'role', question: '谁可申请？' },
  ] }).mockResolvedValueOnce({ ...outcome, acceptance: ['门店可查询三天内退款'] })
    .mockResolvedValueOnce({ ...outcome, passed: false, questions: [{ id: 'time', question: '按什么时间计算？' }] })
    .mockResolvedValueOnce({ ...outcome, acceptance: ['按申请时间查询三天内退款'] })
  await retry()
  const gateId = current().gate!.id
  const first = [{ id: 'scope', answer: '支持' }, { id: 'role', answer: '门店' }]
  await answerQuestions(sessionId, gateId, first)
  expect(calls()).toEqual([2])
  expect(current()).toMatchObject({ stageIndex: 0, status: 'blocked', gate: { id: gateId } })
  useCollab.setState({ sessions: [structuredClone(current())] })
  await expect(answerQuestions(sessionId, gateId, first)).rejects.toThrow()
  await answerQuestions(sessionId, gateId, [{ id: 'days', answer: '三天' }])
  expect(calls()).toEqual([2, 2, 3])
  const review = current().gate!
  expect(review.kind).toBe('redteam')
  await expect(answerQuestions(sessionId, gateId, [{ id: 'days', answer: '两天' }])).rejects.toThrow()
  await expect(confirm()).rejects.toThrow()
  await answerQuestions(sessionId, review.id, [{ id: 'time', answer: '申请时间' }])
  expect(calls()).toEqual([2, 2, 3, 2, 3])
  const doc = current().docs.at(-1)!
  expect(doc.markdown).toContain('按申请时间查询三天内退款')
  expect(current().messages.findLast(m => m.reviewedDocId)?.reviewedDocId).toBe(doc.id)
  expect(current()).toMatchObject({ status: 'blocked', stageIndex: 2, gate: { ownerActorId: 1 } })
  await confirm()
  expect(calls()).toEqual([2, 2, 3, 2, 3, 4, 5, 6])
  expect(current().gate?.kind).toBe('acceptance')
  await send('验收通过', 'accept')
  expect(current().status).toBe('completed')
})

it('未来节点咨询可分批续答，失败重试只执行未答成员，引用意见交主持且冻结门禁不变', async () => {
  await retry()
  const { stageIndex, status, gate, docs } = current()
  execute.mockClear()
  batchLimit.mockReturnValue(1)
  execute.mockResolvedValueOnce({ ...outcome, summary: '核对重复退款' })
    .mockRejectedValueOnce(Error('测试工程师暂时不可用'))
  await consult(sessionId, '@研发工程师 @测试工程师 @稳定性顾问 核对退款边界')
  expect(calls()).toEqual([5])
  const opening = pendingConsultation(current())!
  expect(opening.recipients).toEqual([4, 5, 3])
  expect(current()).toMatchObject({ stageIndex, status, gate, docs })
  await consult(sessionId, '', undefined, opening.id)
  expect(calls()).toEqual([5, 6])
  expect(current().messages.at(-1)).toMatchObject({ type: 'failed', consultationId: opening.id, actorId: 6 })
  expect(current()).toMatchObject({ stageIndex, status, gate, docs })
  useCollab.setState({ sessions: [structuredClone(current())] })
  await consult(sessionId, '', undefined, opening.id)
  expect(calls()).toEqual([5, 6, 6])
  await consult(sessionId, '', undefined, opening.id)
  expect(calls()).toEqual([5, 6, 6, 4])
  expect(pendingConsultation(current())).toBeUndefined()
  await expect(consult(sessionId, '', undefined, opening.id)).rejects.toThrow()
  const peers = consultationContext(current(), opening).peers
  expect(peers.map(m => m.actorId)).toEqual([5, 6, 4])
  await consult(sessionId, '', peers[0].id)
  expect(calls()).toEqual([5, 6, 6, 4, 2])
  const reference = current().messages.find(m => m.referenceId === peers[0].id)!
  expect(consultationContext(current(), reference).reference).toEqual(peers[0])
  expect(current()).toMatchObject({ stageIndex, status, gate, docs })
  expect(current().messages.filter((m: CollabMessage) => m.consultationId && m.type === 'summary')
    .map(m => m.actorId)).toEqual([5, 6, 4, 2])
})

it('每批只运行一个 Bot，续跑至人工节点时立即出现确认门禁', async () => {
  batchLimit.mockReturnValue(1)
  await retry()
  expect(batchLimit).toHaveBeenCalledWith(7)
  expect(calls()).toEqual([2])
  expect(current()).toMatchObject({ status: 'running', stageIndex: 1 })
  await retry()
  expect(calls()).toEqual([2, 3])
  expect(current()).toMatchObject({ stageIndex: 2, status: 'blocked', gate: { kind: 'question', ownerActorId: 1 } })
  await confirm()
  expect(calls()).toEqual([2, 3, 4])
  expect(current()).toMatchObject({ status: 'running', stageIndex: 4 })
  await retry()
  expect(calls()).toEqual([2, 3, 4, 5])
  expect(current()).toMatchObject({ status: 'running', stageIndex: 5 })
  await retry()
  expect(calls()).toEqual([2, 3, 4, 5, 6])
  expect(current()).toMatchObject({ stageIndex: 6, status: 'blocked', gate: { kind: 'acceptance', ownerActorId: 1 } })
  await send('验收通过', 'accept')
  expect(current().status).toBe('completed')
})

it('分批咨询中交给主持核对后，可继续之前未回答的成员', async () => {
  await retry()
  execute.mockClear()
  batchLimit.mockReturnValue(1)
  await consult(sessionId, '@研发工程师 @测试工程师 检查影响范围')
  const first = pendingConsultation(current())!
  const opinion = current().messages.at(-1)!
  await consult(sessionId, '', opinion.id)
  expect(pendingConsultation(current())?.id).toBe(first.id)
  await consult(sessionId, '', undefined, first.id)
  expect(calls()).toEqual([5, 2, 6])
  expect(pendingConsultation(current())).toBeUndefined()
  expect(current().stageIndex).toBe(2)
})

it.each(['中止报错', '迟到答复'])('明确取消后收到%s，终止余下咨询，保留已答成员，重开后不打断流程确认', async reply => {
  await retry()
  const { stageIndex, gate, status, docs } = current()
  execute.mockClear().mockResolvedValueOnce(outcome).mockImplementationOnce(async () => {
    await send('', 'abort')
    if (reply === '迟到答复') return outcome
    throw Error('已取消协作执行')
  })
  await consult(sessionId, '@研发工程师 @测试工程师 @稳定性顾问 核对重试')
  expect(calls()).toEqual([5, 6])
  expect(useCollab.getState()).toMatchObject({ error: '', busy: [] })
  useCollab.setState({ sessions: [structuredClone(current())] })
  const s = current()
  const opening = s.messages.find(m => m.consultationId === m.id)!
  const stopped = s.messages.at(-1)!
  expect(s).toMatchObject({ stageIndex, gate, status, docs })
  expect(stopped).toMatchObject({ type: 'failed', canceled: true, actorId: 6, consultationId: opening.id })
  expect(isConsultationCancellation(stopped)).toBe(true)
  expect(isConsultationCanceled(s, opening)).toBe(true)
  expect(groupRecords(s).at(-1)?.records.at(-1)?.status).toBe('已取消')
  expect(consultationContext(s, opening).peers.map(m => m.actorId)).toEqual([5])
  expect(remaining(s, opening)).toEqual([])
  expect(pendingConsultation(s)).toBeUndefined()
  await expect(consult(sessionId, '', undefined, opening.id)).rejects.toThrow('咨询已更新')
  expect(calls()).toEqual([5, 6])
  const prompt = vi.fn(() => false)
  vi.stubGlobal('window', { confirm: prompt })
  try {
    await confirm()
    expect(prompt).not.toHaveBeenCalled()
  } finally { vi.unstubAllGlobals() }
})

it.each(['human', 'summary'])('在 %s 保存中取消也能终止余下咨询，不误触下一位 Bot', async type => {
  await retry()
  execute.mockClear()
  batchLimit.mockReturnValue(1)
  const ledger = useCollab.getState().ledger!
  const save = ledger.save
  ledger.save = async (s, token) => {
    const last = s.messages.at(-1)!
    if (last.type === type && last.consultationId) await send('', 'abort')
    return save(s, token)
  }
  await consult(sessionId, '@研发工程师 @测试工程师 核对退款')
  expect(calls()).toEqual(type === 'human' ? [] : [5])
  expect(current().messages.at(-1)).toMatchObject({ type: 'failed', canceled: true })
  expect(pendingConsultation(current())).toBeUndefined()
})

it('旧版取消记录只关闭关联咨询，失租中止和其他轮次仍可找回', async () => {
  await retry()
  batchLimit.mockReturnValue(1)
  await consult(sessionId, '@研发工程师 @测试工程师 核对退款')
  const first = pendingConsultation(current())!
  execute.mockRejectedValueOnce(Error('已取消协作执行'))
  await consult(sessionId, '', current().messages.at(-1)!.id)
  const s = current()
  const marker = s.messages.at(-1)!
  delete marker.canceled
  expect(isConsultationCancellation(marker)).toBe(true)
  expect(pendingConsultation(s, 1)).toEqual(first)
  expect(remaining(s, first)).toEqual([5])
  expect(isConsultationCancellation({ ...marker, consultationId: undefined, canceled: true })).toBe(false)
  marker.canceled = true
  marker.text = '[LEASE_HELD] 其他成员正在执行'
  expect(pendingConsultation(s, 1)?.id).toBe(marker.consultationId)
})

it('题单所依据的需求页变化后，保留原答复记录，拒绝旧表单并允许重新澄清', async () => {
  execute.mockResolvedValueOnce({ ...outcome, questions: [{ id: 'a', question: '时间？' }] })
  await retry()
  const before = current()
  const gateId = before.gate!.id
  const newDoc = { ...before.docs[0], version: 2, id: 'changed' }
  useCollab.setState({ sessions: [{ ...before, docs: [...before.docs, newDoc] }] })
  await expect(answerQuestions(sessionId, gateId, [{ id: 'a', answer: '三天' }])).rejects.toThrow('题单已更新')
  await send(gateId, 'refreshQuestions')
  expect(calls()).toEqual([2, 2, 3])
  expect(current().gate?.id).not.toBe(gateId)
  expect(current().stageIndex).toBe(2)
})
