import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudLedger, checkDeliveryLease } from '@/lib/collab/ledger-cloud'
import type { CollabSession } from '@/lib/collab/types'

const rpc = vi.fn()
vi.mock('@/lib/cloud/scope', () => ({ ensureCurrent: () => {} }))
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc }) }))

const create = () => cloudLedger<CollabSession>({ cloud: true, teamId: 1, actorId: 1, spaceKey: '' }, 'collab:test', 0)
const session: CollabSession = {
  id: 's', name: '协作', requirementId: 1, requirementKey: 'RM-1', workflowId: 1, revision: 1,
  stages: [{ actorId: 2, slot: 'coder', title: '研发' }], stageIndex: 0, status: 'running',
  messages: [], comments: [], docs: [], assets: [], updatedAt: '2026-12-26T12:00:00Z',
}
const unavailable = { error: { message: 'TypeError: Failed to fetch', code: '' } }
const success = { error: null, data: [] }
const token = crypto.randomUUID()

beforeEach(() => {
  const cache = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => cache.get(k), setItem: (k: string, v: string) => cache.set(k, v) })
  rpc.mockReset()
  rpc.mockResolvedValue(success)
})

describe('协作账本离线回放', () => {
  it('断网新建没有排队抢占后续的协作', async () => {
    const ledger = create()
    rpc.mockResolvedValueOnce(unavailable)
    await expect(ledger.transact({ action: 'save', id: 'new', revision: 0, snapshot: { ...session, id: 'new', revision: 0 } }))
      .rejects.toThrow('本机离线')
    await ledger.transact({ action: 'list' })
    expect(rpc.mock.calls.map(([, args]) => args.p_action)).toEqual(['save', 'list'])
  })
  it('拒绝离线新租约，保留原执行的待同步快照并按修订号重放', async () => {
    const ledger = create()
    rpc.mockResolvedValueOnce({ data: [session], error: null })
    await ledger.transact({ action: 'list' })
    await ledger.transact({ action: 'acquire', id: session.id, revision: 1, token })
    await checkDeliveryLease(session)
    rpc.mockResolvedValue(unavailable)
    await expect(ledger.transact({ action: 'acquire', id: 'new', revision: 1, token })).rejects.toThrow('本机离线')
    for (const revision of [1, 2]) {
      await ledger.transact({ action: 'save', id: session.id, revision, token, snapshot: { ...session, revision } })
    }
    await ledger.transact({ action: 'release', id: session.id, token })
    await expect(checkDeliveryLease(session)).rejects.toThrow('租约不存在')
    expect(localStorage.getItem('collab:test')).not.toContain(token)
    const reopened = create()
    expect((await reopened.transact({ action: 'list' }))[0].revision).toBe(3)
    rpc.mockReset()
    rpc.mockResolvedValue(success)
    await reopened.transact({ action: 'list' })
    const writes = rpc.mock.calls.map(([, args]) => args).filter(args => args.p_action === 'save')
    expect(writes.map(args => args.p_expected)).toEqual([1, 2])
    expect(reopened.offline()).toBe(false)
  })

  it('重连冲突保留本机待同步内容', async () => {
    const ledger = create()
    rpc.mockResolvedValueOnce({ data: [session], error: null }).mockResolvedValueOnce(unavailable)
    await ledger.transact({ action: 'list' })
    await ledger.transact({ action: 'save', id: session.id, revision: 1, snapshot: { ...session, name: '离线修改' } })
    rpc.mockResolvedValue({ error: { message: '[CAS_CONFLICT] 协作版本冲突' } })
    const reopened = create()
    expect((await reopened.transact({ action: 'list' }))[0].name).toBe('离线修改')
    expect(reopened.offline()).toBe(true)
    expect(reopened.syncError()).toContain('协作版本冲突')
  })
})

it('写入成功却丢失响应时，在重新领取租约之前识别同一快照', async () => {
  const ledger = create()
  rpc.mockResolvedValueOnce({ data: [session], error: null })
  await ledger.transact({ action: 'list' })
  await ledger.transact({ action: 'acquire', id: 's', revision: 1, token })
  const next = { ...session, name: '已落库' }
  rpc.mockResolvedValue(unavailable)
  await ledger.transact({ action: 'save', id: 's', snapshot: next, revision: 1, token })
  await ledger.transact({ action: 'release', id: 's', token })
  rpc.mockReset().mockResolvedValue({ data: [{ revision: 2, ...Object.fromEntries(
    Object.entries(next).filter(([key]) => key !== 'revision').reverse()) }], error: null })
  const reopened = create()
  await reopened.transact({ action: 'list' })
  expect(rpc.mock.calls.every(([, p]) => p.p_action === 'list')).toBe(true)
  expect(reopened.conflicts()).toEqual([])
  expect(JSON.parse(localStorage.getItem('collab:test')!).queue).toEqual([])
})

it('离线改名冲突可核对两份内容，其他会话继续同步，显式合并保留云端批注', async () => {
  const ledger = create()
  const other = { ...session, id: 's2' }
  rpc.mockResolvedValueOnce({ data: [session, other], error: null }).mockResolvedValue(unavailable)
  await ledger.transact({ action: 'list' })
  await ledger.transact({ action: 'save', id: 's', revision: 1, snapshot: { ...session, name: '本机' } })
  await ledger.transact({ action: 'save', id: 's2', revision: 1, snapshot: { ...other, name: '可回放' } })
  const remote = { ...session, revision: 2, name: '远端', comments: [{ actorId: 9, text: '补充' }] }
  const rows = [remote, { ...other, name: '可回放', revision: 2 }]
  rpc.mockReset().mockImplementation(async (_, p) => p.p_action === 'list' ? { data: rows, error: null } : success)
  const reopened = create()
  const list = await reopened.transact({ action: 'list' })
  expect(list.find(s => s.id === 's2')?.revision).toBe(2)
  const [conflict] = reopened.conflicts()
  expect(conflict.local.name).toBe('本机')
  expect(conflict.remote?.name).toBe('远端')
  await reopened.transact({ action: 'acquire', id: 's2', revision: 2, token })
  await reopened.resolve(conflict, true)
  expect(rpc.mock.calls.at(-1)?.[1]).toMatchObject({ p_action: 'save', p_id: 's', p_expected: 2,
    p_snapshot: { name: '本机', comments: remote.comments } })
  expect(JSON.parse(localStorage.getItem('collab:test')!).queue).toEqual([])
})

describe('执行中的租约恢复', () => {
  const acquire = { action: 'acquire', id: 's', token, revision: 1 } as const
  const renew = { action: 'renew', id: 's', token } as const
  const snapshot = { ...session, docs: [{
    kind: 'plan' as const, id: 'doc', title: '实施方案', version: 1, summary: '结果', markdown: '本机结果',
    actorId: 2, createdAt: session.updatedAt,
  }] }
  const save = { action: 'save', id: 's', token, revision: 1, snapshot } as const
  const expired = { error: { message: '[LEASE_EXPIRED] 协作执行租约已过期' } }

  it.each(['[LEASE_HELD]', '[CAS_CONFLICT]'])('保存被拒 %s 后即使远端释放也只读保留本机结果', async message => {
    const ledger = create()
    await ledger.transact(acquire)
    rpc.mockResolvedValueOnce({ error: { message } })
    await ledger.transact(save)
    expect(ledger.conflicts()).toMatchObject([{ reason: message, canMerge: false }])
    await ledger.transact({ action: 'release', id: 's', token })
    rpc.mockResolvedValue(unavailable)
    const offline = create()
    await offline.transact({ action: 'list' })
    expect(offline.conflicts()).toMatchObject([{ reason: message, canMerge: false }])
    rpc.mockReset().mockResolvedValue({ data: [session], error: null })
    const reopened = create()
    const [local] = await reopened.transact({ action: 'list' })
    expect(local.docs).toEqual(snapshot.docs)
    expect(reopened.conflicts()).toMatchObject([{ local, remote: session, reason: message, canMerge: false }])
    await expect(reopened.transact(acquire)).rejects.toThrow(message)
    await expect(reopened.transact({ action: 'save', id: 's', revision: 2, snapshot: local })).rejects.toThrow(message)
    expect(rpc.mock.calls.every(([, p]) => p.p_action === 'list')).toBe(true)
  })

  it.each(['acquire', 'save', 'renew'])('离线重放 %s 确认失租后持久化冲突，释放失败也不能掩盖原始错误', async action => {
    const ledger = create()
    await ledger.transact(acquire)
    rpc.mockResolvedValueOnce(unavailable)
    await ledger.transact(save)
    if (action !== 'renew') await ledger.transact({ action: 'release', id: 's', token })
    const message = '[LEASE_HELD] 另一台设备正在执行'
    rpc.mockImplementation(async (_, p) => {
      if (p.p_action === action) return { error: { message } }
      if (p.p_action === 'release') return unavailable
      return { data: [session], error: null }
    })
    const replay = action === 'renew' ? ledger : create()
    await replay.transact({ action: 'list' })
    expect(replay.conflicts()).toMatchObject([{ reason: message, canMerge: false }])
    expect(JSON.parse(localStorage.getItem('collab:test')!).queue).toMatchObject([{ lostLease: message }])
    rpc.mockReset().mockResolvedValue({ data: [session], error: null })
    const reopened = create()
    await reopened.transact({ action: 'list' })
    expect(reopened.conflicts()).toMatchObject([{ reason: message, remote: session, canMerge: false }])
    expect(rpc.mock.calls.every(([, p]) => p.p_action === 'list')).toBe(true)
  })

  it('续租断网后，列表刷新不能清除租约待确认状态，保存按原修订号重新领取', async () => {
    const ledger = create()
    await ledger.transact(acquire)
    rpc.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce({ data: [session], error: null })
    await ledger.transact(renew)
    await ledger.transact({ action: 'list' })
    expect(ledger.offline()).toBe(true)
    rpc.mockClear().mockResolvedValueOnce(expired)
    await ledger.transact(save)
    expect(rpc.mock.calls.map(([, args]) => [args.p_action, args.p_expected])).toEqual([
      ['renew', 1], ['acquire', 1], ['save', 1],
    ])
    expect(ledger.offline()).toBe(false)
  })

  it('远端已推进时保留本机交付文档，禁止自动合并与跨阶段执行', async () => {
    const ledger = create()
    await ledger.transact(acquire)
    const remote = { ...session, revision: 2, name: '远端修改' }
    rpc.mockResolvedValueOnce(unavailable).mockResolvedValueOnce({ data: [remote], error: null })
    await ledger.transact(renew)
    await ledger.transact({ action: 'list' })
    rpc.mockResolvedValueOnce(expired).mockResolvedValueOnce({ error: { message: '[CAS_CONFLICT] 协作版本冲突' } })
    await ledger.transact(save)
    await expect(ledger.confirmExecution({ ...snapshot, revision: 2 }, token)).rejects.toThrow('待同步')
    rpc.mockResolvedValue({ data: [remote], error: null })
    const reopened = create()
    const [local] = await reopened.transact({ action: 'list' })
    expect(local.docs).toEqual(snapshot.docs)
    expect(reopened.conflicts()).toMatchObject([{ local, remote, canMerge: false }])
    expect(rpc.mock.calls.some(([, args]) => args.p_action === 'save')).toBe(false)
  })

  it('在新阶段开始前拒绝过期租约和断网，检查必须匹配当前修订号', async () => {
    const ledger = create()
    await ledger.transact(acquire)
    rpc.mockResolvedValueOnce(expired).mockResolvedValueOnce(unavailable)
    await expect(ledger.confirmExecution(session, token)).rejects.toThrow('已过期')
    await expect(ledger.confirmExecution(session, token)).rejects.toThrow('连接中断')
    await expect(ledger.confirmExecution({ ...session, revision: 2 }, token)).rejects.toThrow('租约失效')
    expect(rpc.mock.calls.at(-1)?.[1]).toMatchObject({ p_action: 'renew', p_expected: 1, p_token: token })
  })

  it('其他会话成功后，待同步队列仍需重试', async () => {
    const ledger = create()
    await ledger.transact(acquire)
    rpc.mockResolvedValueOnce(unavailable)
    await ledger.transact(save)
    await ledger.transact({ action: 'save', id: 'other', revision: 1, snapshot: { ...session, id: 'other' } })
    expect(ledger.offline()).toBe(true)
    await ledger.transact({ action: 'list' })
    expect(ledger.offline()).toBe(false)
    expect(rpc.mock.calls.at(-2)?.[1]).toMatchObject({ p_action: 'save', p_id: 's', p_expected: 1 })
  })
})

it('存储满额时在线读写继续，离线写入须持久化后才能确认', async () => {
  const ledger = create()
  const full = () => { throw new DOMException('Quota exceeded', 'QuotaExceededError') }
  vi.spyOn(localStorage, 'setItem').mockImplementation(full)
  rpc.mockResolvedValueOnce({ data: [session], error: null })
  expect(await ledger.transact({ action: 'list' })).toEqual([session])
  await ledger.transact({ action: 'save', id: 's', revision: 1, snapshot: { ...session, name: '在线保存' } })
  rpc.mockResolvedValue(unavailable)
  await expect(ledger.transact({ action: 'save', id: 's', revision: 2, snapshot: { ...session, revision: 2 } }))
    .rejects.toThrow('待同步内容未保存')
  expect(await ledger.transact({ action: 'list' })).toMatchObject([{ name: '在线保存', revision: 2 }])
})

it('空间不足时只落盘待同步会话，重开仍能恢复', async () => {
  const ledger = create()
  const other = { ...session, id: 'other' }
  rpc.mockResolvedValueOnce({ data: [session, other], error: null }).mockResolvedValue(unavailable)
  await ledger.transact({ action: 'list' })
  const write = localStorage.setItem
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (value.includes('other')) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    write(key, value)
  })
  await ledger.transact({ action: 'save', id: 's', revision: 1, snapshot: { ...session, name: '待同步' } })
  expect(await create().transact({ action: 'list' })).toMatchObject([{ name: '待同步', revision: 2 }])
})

it('浏览器拒绝访问本机存储时，云端读取与提交仍可用', async () => {
  const deny = () => { throw new DOMException('Access denied', 'SecurityError') }
  vi.spyOn(localStorage, 'getItem').mockImplementation(deny)
  vi.spyOn(localStorage, 'setItem').mockImplementation(deny)
  const ledger = create()
  rpc.mockResolvedValueOnce({ data: [session], error: null })
  expect(await ledger.transact({ action: 'list' })).toEqual([session])
  await ledger.transact({ action: 'save', id: 's', revision: 1, snapshot: session })
  expect(ledger.offline()).toBe(false)
})

it('放弃冲突时完整缓存超额，重开后也不会重放已放弃的内容', async () => {
  const ledger = create()
  rpc.mockResolvedValueOnce({ data: [session], error: null }).mockResolvedValue(unavailable)
  await ledger.transact({ action: 'list' })
  await ledger.transact({ action: 'save', id: 's', revision: 1, snapshot: { ...session, name: '已放弃' } })
  const remote = { ...session, revision: 2, name: '云端' }
  rpc.mockResolvedValue({ data: [remote], error: null })
  await ledger.transact({ action: 'list' })
  const write = localStorage.setItem
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (value.includes('云端')) throw new DOMException('Quota exceeded', 'QuotaExceededError')
    write(key, value)
  })
  await ledger.resolve(ledger.conflicts()[0], false)
  expect(JSON.parse(localStorage.getItem('collab:test')!).queue).toEqual([])
  const reopened = create()
  expect(await reopened.transact({ action: 'list' })).toEqual([remote])
  expect(reopened.conflicts()).toEqual([])
})
