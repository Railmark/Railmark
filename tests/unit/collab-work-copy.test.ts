import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execute } from '@/lib/collab/runner'
import { editContext } from '@/lib/collab/edit-context'
import { codingInputs } from '@/lib/collab/coding-inputs'
import { message } from '@/lib/collab/relay'
import { VerificationBlock } from '@/lib/collab/verification-block'
import type { CollabSession } from '@/lib/collab/types'
import type { Requirement } from '@/lib/mygo'
import { coderA, makeDelivery, memStorage, signed, tester } from './cloud-workflow-migration-fixtures'

const { editWorkflow, verifyWorkflow, runAgent } = vi.hoisted(() => ({
  editWorkflow: vi.fn(), verifyWorkflow: vi.fn(), runAgent: vi.fn(),
}))
vi.mock('mygo-runtime', () => ({ Channel: class { close() {} } }))
vi.mock('@/lib/mygo-automation', () => ({ Automation: { editWorkflow, verifyWorkflow, runAgent } }))
vi.mock('@/lib/collab/cloud-delivery', () => ({}))
vi.mock('@/lib/cloud/local-git-bridge', () => ({}))
vi.mock('@/lib/cloud/workflow-auth', () => ({}))
vi.mock('@/lib/cloud/scope', () => ({ scopeKey: () => 'local' }))
vi.mock('@/lib/cloud/team-store', () => ({ useTeamStore: { getState: () => ({ actors: [coderA, tester] }) } }))
vi.mock('@/lib/collab/plan', () => ({ runnerId: () => 'pi' }))
vi.mock('@/lib/workspace-store', () => ({
  useWorkspace: { getState: () => ({ data: { requirements: [], planning: { handoffs: [signed] } } }) },
}))

const target = makeDelivery(42, 7, 'orders-api')
const req = { id: 88, title: '历史迁移', scope: '国内', implementation: '', acceptance: 'AC1 兼容通过',
  projects: [target] } as Requirement
const session: CollabSession = {
  id: 'session', runId: 'run', name: '交付', requirementId: req.id, requirementKey: 'RM-88', revision: 1,
  workflowId: 21, stageIndex: 0, status: 'running', updatedAt: '', comments: [], assets: [],
  docs: [
    { id: 'r', kind: 'requirement', actorId: 1, version: 2, title: '需求页', summary: '', createdAt: '',
      markdown: '每页最多 15 条\npassword=private-value', acceptance: ['每页最多 15 条'] },
    { id: 'p', kind: 'plan', actorId: 1, version: 1, title: '方案', summary: '', createdAt: '', markdown: '服务端校验' },
  ],
  messages: [{ id: 'm', type: 'human', stageIndex: 0, actorId: 1, text: '保留分页游标', createdAt: '' }],
  stages: [{ actorId: coderA.id, slot: 'coder', title: '研发' }, { actorId: tester.id, slot: 'tester', title: '测试' }],
}
const copy = { artifact: '20261222-101010', baseCommit: 'b'.repeat(40), digest: 'a'.repeat(64) }
const report = '隔离 go test -count=1\n' + ' '.repeat(510) + '通过 TestAC1'
const run = (stageIndex: number, current = session, requirement = req) =>
  execute({ ...current, stageIndex }, requirement, stageIndex ? tester : coderA,
    'local', false, () => {}, new AbortController().signal)

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('localStorage', memStorage())
  editWorkflow.mockResolvedValue({ ...copy, summary: '已修改' })
  verifyWorkflow.mockResolvedValue({ ...copy, base: copy.baseCommit, status: 'passed', report })
  runAgent.mockResolvedValue(JSON.stringify({ summary: '待复核', unverifiedItems: [] }))
})
afterEach(() => vi.unstubAllGlobals())

it('研发与测试只读取本轮交付副本，验收证据保留验证器完整报告', async () => {
  await run(0)
  expect((await run(1)).reports).toEqual([report])
  expect(verifyWorkflow.mock.calls[0][0].artifact).toEqual(copy.artifact)
  const expected = { ...copy, directoryId: target.directoryId, group: target.group, branch: target.branch,
    revision: signed.revision, snapshot: expect.any(String) }
  for (const [request] of runAgent.mock.calls) {
    expect(request.targets).toEqual([])
    expect(request.copies).toEqual([expected])
  }
  verifyWorkflow.mockResolvedValueOnce({ ...copy, artifact: 'another', base: copy.baseCommit, status: 'passed', report })
  await expect(run(1)).rejects.toThrow('独立验证回执与交付副本不一致，请退回研发，@研发 重新交付后再验证')
  verifyWorkflow.mockRejectedValueOnce(Error('[ARTIFACT_INVALID] 本机凭据丢失'))
  await expect(run(1)).rejects.toThrow('@研发')
  expect(runAgent).toHaveBeenCalledTimes(2)
})

it('本地研发自测独立记录，单纯复验沿用当前副本，不重复改码', async () => {
  const scoped = message({ ...session, docs: [], stages: [
    { ...session.stages[0], id: 'coder', inputs: [] },
    { ...session.stages[1], id: 'tester', inputs: ['coder'] },
  ], workflowSnapshot: { name: '协作', version: '1', skipped: [], skippedIds: [], cloud: false,
    risk: { level: 2, reasons: ['常规变更'], multi: false, policy: {} }, targetDigest: '' } },
  coderA.id, 'summary', '已交付')
  const result = await run(0, scoped)
  expect(result.evidence?.join('')).toContain('研发自测')
  expect(result.reports).toBeUndefined()
  expect(verifyWorkflow).toHaveBeenCalledWith(expect.objectContaining({ artifact: copy.artifact, sessionId: '' }), true)
  const checked = await run(1, scoped)
  expect(checked.evidence?.join('')).toContain('独立验证')
  expect(checked.reports).toEqual([report])
  expect(editWorkflow).toHaveBeenCalledOnce()
})

it('本地和云端改码资料经过真实 Go EditPrompt 后保留需求、方案、反馈及验收版本', async () => {
  await run(0)
  const local = editWorkflow.mock.calls[0][0].context
  const cloud = editContext(codingInputs(session, 0, req).context, session, req, {
    instructions: '按上游约定修改', feedback: '兼容旧接口', intent: 'fresh',
  })
  const output = execFileSync('go', ['test', '-count=1', '-v', '-run', '^TestCollaborationEditPromptBridge$', './internal/automation/evidence'], {
    encoding: 'utf8', env: { ...process.env, RAILMARK_TEST_EDIT_CONTEXT: JSON.stringify([local, cloud]) },
  })
  const envelopes = output.split('\n').filter(line => line.startsWith('EDIT_ENVELOPE '))
    .map(line => JSON.parse(line.slice('EDIT_ENVELOPE '.length)))
  expect(envelopes).toHaveLength(2)
  for (const env of envelopes) {
    expect(env.collaboration).toMatchObject({
      requirements: expect.stringContaining('每页最多 15 条'), plan: '服务端校验', decisions: ['保留分页游标'],
    })
    expect(env.instructions).toContain('AC1V2')
    expect(env.evidence.Current.Acceptance).toBe('已签署条款')
  }
  expect(envelopes[1].feedback).toBe('兼容旧接口')
  expect(output).not.toContain('private-value')
}, 60_000)

it('重试沿用同一副本，需求、方案、退回意见或签署变更后拒绝旧副本', async () => {
  await run(0)
  await run(0, { ...session, runId: 'retry' })
  expect(editWorkflow).toHaveBeenCalledTimes(1)
  for (const index of [0, 1]) {
    const docs = session.docs.map((doc, i) => i === index ? { ...doc, markdown: '更新' } : doc)
    await expect(run(1, { ...session, docs })).rejects.toThrow('协作内容不一致')
  }
  const messages = [...session.messages, { ...session.messages[0], id: 'return', text: '重新实施', returnTo: 0 }]
  await expect(run(1, { ...session, messages })).rejects.toThrow('协作内容不一致')
  await expect(run(1, session, { ...req, scope: '变更' })).rejects.toThrow('需求交接')
  expect(verifyWorkflow.mock.calls.map(([, test]) => test)).toEqual([false])
  await run(0, { ...session, messages })
  expect(editWorkflow.mock.calls[1][0].artifact).toBe('')
  await expect(run(1)).rejects.toThrow('协作内容不一致')
})

it('验证失败时停止，保留未核验的仓库数量且不透出日志', async () => {
  const multi = { ...req, projects: [target, makeDelivery(43, 8, 'orders-web')] }
  await run(0, session, multi)
  verifyWorkflow.mockResolvedValueOnce({ ...copy, base: copy.baseCommit, status: 'failed', report: 'private-log' })
  const error = await run(1, session, multi).catch(e => e)
  expect(error).toBeInstanceOf(VerificationBlock)
  expect(error.status).toBe('failed')
  expect(error.message).toContain('另有 1 个仓库尚未核验')
  expect(error.message).not.toContain('private-log')
  expect(verifyWorkflow).toHaveBeenCalledTimes(1)
  expect(runAgent).toHaveBeenCalledTimes(1)
})

it('多仓先核验全部仓库，人工核验列出所有待补证仓库，失败优先阻断', async () => {
  const multi = { ...req, projects: [target, makeDelivery(43, 8, 'orders-web')] }
  await run(0, session, multi)
  const check = { ...copy, base: copy.baseCommit, status: 'manual', report: 'private-log' }
  verifyWorkflow.mockResolvedValue(check)
  const error = await run(1, session, multi).catch(e => e)
  expect(error).toBeInstanceOf(VerificationBlock)
  expect(error.status).toBe('manual')
  expect(error.message).toContain('orders-api、orders-web')
  expect(error.message).not.toContain('private-log')
  expect(verifyWorkflow).toHaveBeenCalledTimes(2)
  verifyWorkflow.mockResolvedValueOnce(check).mockResolvedValueOnce({ ...check, status: 'failed' })
  await expect(run(1, session, multi)).rejects.toMatchObject({ status: 'failed', message: expect.stringContaining('orders-web') })
  await expect(run(1, session, multi)).rejects.toMatchObject({ status: 'failed' })
  expect(runAgent).toHaveBeenCalledTimes(1)
})

it('多仓改码中断后仅重试缺失的仓库，所有副本齐备前拒绝测试', async () => {
  const multi = { ...req, projects: [target, makeDelivery(43, 8, 'orders-web')] }
  editWorkflow.mockResolvedValueOnce({ ...copy, summary: '已修改' }).mockRejectedValueOnce(Error('中断'))
  await expect(run(0, session, multi)).rejects.toThrow('中断')
  await expect(run(1, session, multi)).rejects.toThrow('协作内容不一致')
  expect(verifyWorkflow).not.toHaveBeenCalled()
  editWorkflow.mockResolvedValueOnce({ ...copy, artifact: '20261222-101011', summary: '已修改' })
  await run(0, session, multi)
  expect(editWorkflow.mock.calls.map(([order]) => order.directoryId)).toEqual([7, 8, 8])
  expect(verifyWorkflow).toHaveBeenCalledWith(expect.objectContaining({ directoryId: 7, sessionId: '' }), false)
})

it.each(['target', 'base', 'digest'])('多仓中断后校验 %s，重新改码仅覆盖失效或缺失的仓库', async field => {
  const multi = { ...req, projects: [target, makeDelivery(43, 8, 'orders-web'), makeDelivery(44, 9, 'orders-db')] }
  const stable = { ...copy, artifact: 'stable', summary: '已修改' }
  editWorkflow.mockResolvedValueOnce({ ...copy, summary: '已修改' }).mockResolvedValueOnce(stable)
    .mockRejectedValueOnce(Error('中断'))
  await expect(run(0, session, multi)).rejects.toThrow('中断')
  if (field === 'target') verifyWorkflow.mockRejectedValueOnce(Error('[ARTIFACT_TARGET_CHANGED] 基准变更'))
  else verifyWorkflow.mockResolvedValueOnce({ ...copy, base: copy.baseCommit, [field]: 'changed' })
  verifyWorkflow.mockResolvedValueOnce({ ...stable, base: stable.baseCommit })
  editWorkflow.mockResolvedValueOnce({ ...copy, artifact: 'fresh', summary: '已修改' })
    .mockResolvedValueOnce({ ...copy, artifact: 'last', summary: '已修改' })
  await run(0, { ...session, runId: 'retry' }, multi)
  expect(editWorkflow.mock.calls.slice(3).map(([order]) => [order.directoryId, order.artifact])).toEqual([[7, ''], [9, '']])
  expect(runAgent.mock.calls[0][0].copies.map((item: { artifact: string }) => item.artifact)).toEqual(['fresh', 'stable', 'last'])
})

it('副本暂时不可访问时停止重试，保留已有交付凭据', async () => {
  await run(0)
  verifyWorkflow.mockRejectedValueOnce(Error('权限不足'))
  await expect(run(0)).rejects.toThrow('权限不足')
  await run(0)
  expect(editWorkflow).toHaveBeenCalledTimes(1)
  expect(runAgent).toHaveBeenCalledTimes(2)
})

it('改码按 UTF-8 字节限制资料，超限时在调用引擎前停止', async () => {
  const docs = [{ ...session.docs[0], markdown: '验收'.repeat(12_000) }]
  await expect(run(0, { ...session, docs })).rejects.toThrow('64 KiB')
  expect(editWorkflow).not.toHaveBeenCalled()
})

it('群内咨询不读取副本或写入仓库，不改变编码依据，超出最近二十条的引用和答复仍可定位', async () => {
  const plain: CollabSession = { ...session, messages: [
    { id: 'ref', type: 'summary', actorId: tester.id, text: '此前的测试建议', createdAt: '' },
    { id: 'questions', type: 'question', actorId: tester.id, text: '时间范围', createdAt: '',
      questions: [{ id: 'Q1', question: '保留天数？' }] },
    { id: 'answer', type: 'human', actorId: 1, text: '保留三天', createdAt: '',
      answerTo: 'questions', answers: [{ id: 'Q1', answer: '保留三天' }] },
    ...Array.from({ length: 22 }, (_, i) => ({ ...session.messages[0], id: String(i) })),
  ] }
  const opening = { ...session.messages[0], id: 'ask', consultationId: 'ask', referenceId: 'ref', recipients: [0], text: '仅讨论' }
  const asked = { ...plain, messages: [...plain.messages, opening] }
  expect(codingInputs(asked, 0, req)).toEqual(codingInputs(plain, 0, req))
  await execute(asked, req, coderA, 'local', false, () => {}, new AbortController().signal, false, opening)
  expect(editWorkflow).not.toHaveBeenCalled()
  expect(verifyWorkflow).not.toHaveBeenCalled()
  const [request] = runAgent.mock.calls[0]
  expect(request).toMatchObject({ copies: [], targets: [] })
  const context = JSON.parse(request.prompt.split('\n').at(-1))
  expect(context.consultation.reference.text).toBe('此前的测试建议')
  expect(context.decisions[0].answers).toEqual([{ id: 'Q1', question: '保留天数？', answer: '保留三天' }])
})
