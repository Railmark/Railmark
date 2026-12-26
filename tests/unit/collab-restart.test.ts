import { journal, mocks, req, request, session } from './collab-delivery-fixture'
import { afterEach, expect, it, vi } from 'vitest'
import { cloudDelivery } from '@/lib/collab/cloud-delivery'
import { signed, snapshot } from './cloud-workflow-migration-fixtures'

afterEach(() => vi.unstubAllGlobals())

it.each(['新会话', '同会话重新签字', '签字内容变更'])('%s须确认重启，保留旧记录并使用新运行', async kind => {
  await cloudDelivery(session, req, request)
  const old = JSON.parse(journal)
  const next = kind === '新会话' ? { ...session, id: crypto.randomUUID() } : session
  const revision = kind === '新会话' ? 1 : 2
  const source = kind === '签字内容变更' ? snapshot.replace('国内', '国际') : snapshot
  mocks.env.mockReturnValue({ ...mocks.env(), history: [{ ...signed, revision, snapshot: source }], snapshot: source })
  const order = { ...request, sessionId: next.id }
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('window', { confirm })
  await expect(cloudDelivery(next, req, order)).rejects.toThrow('取消')
  expect(JSON.parse(journal)).toEqual(old)
  await cloudDelivery(next, req, order)
  const [, params] = mocks.rpc.mock.calls.find(([name]) => name === 'workflow_collab_restart')!
  expect(params).toMatchObject({ p_signoff_revision: revision, p_session_revision: session.revision, p_session_token: 'private-session-token' })
  expect(journal).not.toContain('private-session-token')
  const clean = JSON.parse(params.p_body)
  expect(clean.previous).toEqual([old.run])
  expect(clean.run).toMatchObject({ collabSessionId: next.id, snapshot: source, cursor: 0, log: [] })
  expect(clean.run.runId).not.toBe(old.run.runId)
  expect(clean).not.toHaveProperty('job')
  expect(clean).not.toHaveProperty('pending')
  expect(mocks.edit.mock.calls[1][0]).toMatchObject({ runId: clean.run.runId, revision, epoch: 1, artifact: '' })
  await cloudDelivery(next, req, order)
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(mocks.edit).toHaveBeenCalledTimes(2)
  expect(JSON.parse(journal).previous).toEqual([old.run])
})

it('旧记录缺少运行标识时走历史归档接口，重试使用新运行', async () => {
  await cloudDelivery(session, req, request)
  const old = JSON.parse(journal)
  delete old.run.runId
  mocks.rpc.mockReturnValueOnce({ abortSignal: async () => ({ data: { revision: 5, body: JSON.stringify(old) }, error: null }) })
  const confirm = vi.fn().mockReturnValue(true)
  vi.stubGlobal('window', { confirm })
  await cloudDelivery(session, req, request)
  const [, params] = mocks.rpc.mock.calls.find(([name]) => name === 'workflow_history_restart')!
  const clean = JSON.parse(params.p_body)
  expect(clean.run).toMatchObject({ collabSessionId: session.id, cursor: 0, log: [] })
  expect(clean).not.toHaveProperty('previous')
  expect(clean.run.runId).not.toBe(session.id)
  await cloudDelivery(session, req, request)
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(mocks.edit).toHaveBeenCalledTimes(2)
})

it('离线缓存只读时拒绝重启', async () => {
  await cloudDelivery(session, req, request)
  const old = JSON.parse(journal)
  delete old.run.runId
  localStorage.setItem('railmark.workflow.v1:test:req:88', JSON.stringify(old))
  mocks.rpc.mockReturnValueOnce({ abortSignal: async () => { throw Error('offline') } })
  const confirm = vi.fn()
  vi.stubGlobal('window', { confirm })
  await expect(cloudDelivery(session, req, request)).rejects.toThrow('历史记录未同步')
  expect(confirm).not.toHaveBeenCalled()
  expect(mocks.edit).toHaveBeenCalledTimes(1)
})

it('缺少签字、测试阶段或协作租约丢失均不能重启', async () => {
  await cloudDelivery(session, req, request)
  const old = journal
  const confirm = vi.fn().mockReturnValue(true)
  vi.stubGlobal('window', { confirm })
  const env = mocks.env()
  mocks.env.mockReturnValueOnce({ ...env, history: [] })
  const next = { ...session, id: crypto.randomUUID() }
  const order = { ...request, sessionId: next.id }
  await expect(cloudDelivery(next, req, order)).rejects.toThrow('产品确认')
  await expect(cloudDelivery({ ...next, stageIndex: 4 }, req, { ...order, actorId: '3', stage: 'tester' }))
    .rejects.toThrow('退回研发')
  expect(confirm).not.toHaveBeenCalled()
  mocks.lease.mockResolvedValueOnce(undefined).mockRejectedValueOnce(Error('租约已过期'))
  await expect(cloudDelivery(next, req, order)).rejects.toThrow('租约已过期')
  expect(journal).toBe(old)
  expect(mocks.edit).toHaveBeenCalledTimes(1)
})
