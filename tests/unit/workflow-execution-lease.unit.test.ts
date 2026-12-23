import { afterEach, expect, it, vi } from 'vitest'
import { createCloudWorkflowBackend } from '@/lib/cloud/workflow-record-repository'
import { openJournal } from '@/lib/orchestration/journal'
import { enqueue, type JobControl } from '@/lib/orchestration/queue'
import { emptyPending } from '@/lib/orchestration/checkpoint'
import { resolvePlan } from '@/lib/orchestration/plan'
import { start } from '@/lib/orchestration/run'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/cloud/supabase-client', () => ({ getSupabase: () => ({ rpc }), isSupabaseConfigured: () => false }))
afterEach(() => vi.useRealTimers())

function fixture() {
  let revision = 0, body = '', locked = false, conflict = false
  let delayed: (() => void) | undefined
  const actions: string[] = []
  const clock = () => ({ serverNow: new Date(0).toISOString(), expiresAt: new Date(32_000).toISOString() })
  rpc.mockImplementation((fn: string, p: Record<string, unknown>) => {
    const invoke = async () => {
      if (fn === 'workflow_record_read') return { revision, body, locked }
      if (fn === 'workflow_lease_renew') {
        const { promise, resolve } = Promise.withResolvers<void>()
        delayed = resolve
        await promise // unresponsive transport ignores even its HTTP abort signal
        return { ...clock(), leaseId: 'private-id', locked: true }
      }
      if (p.p_expected !== revision || conflict) throw Error('[CAS_CONFLICT]')
      if (fn === 'workflow_lease_acquire') {
        body = String(p.p_body); locked = true
        return { revision: ++revision, leaseId: 'private-id', leaseToken: 'private-token', ...clock() }
      }
      if (fn === 'workflow_lease_commit') {
        if (!locked || p.p_lease_id !== 'private-id' || p.p_lease_token !== 'private-token') throw Error('[LEASE_CREDENTIAL_INVALID]')
        const action = String(p.p_action); actions.push(action); locked = action === 'save'; body = String(p.p_body)
        return { revision: ++revision, leaseId: 'private-id', ...clock(), locked }
      }
      throw Error('unexpected ' + fn)
    }
    return { abortSignal: async () => ({ data: await invoke(), error: null }) }
  })
  const backend = createCloudWorkflowBackend(10, 'req:1')
  const open = () => openJournal({ getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() }, 'cloud:req:1', backend)
  return { open, backend, actions, recover: () => delayed?.(), conflict: () => { conflict = true }, body: () => body }
}

it('服务器时限独立于悬挂的续租，断网恢复的迟到响应不得复活已取消的执行实例', async () => {
  vi.useFakeTimers()
  const f = fixture(), journal = await f.open(), canceled = vi.fn()
  let control!: JobControl
  const work = enqueue('cloud:req:1', journal, '检查', () => {}, async (save, c) => {
    control = c
    await vi.advanceTimersByTimeAsync(33_000)
    await save({ pending: { ...emptyPending, text: '迟到' } })
  }, { onCancel: canceled })
  await expect(work).rejects.toThrow('过期')
  f.recover(); await Promise.resolve()
  expect(canceled).toHaveBeenCalledOnce()
  expect(() => control.credentials!(10,'req:1')).toThrow('租约')
  await expect(f.backend.command(0,'',control.jobId)).rejects.toThrow('LEASE_CREDENTIAL_INVALID')
  expect(f.body()).not.toContain('迟到')
})

it('慢续租与最终提交并行：仅一次完成，迟到续租不能复活凭据', async () => {
  vi.useFakeTimers()
  const f = fixture(), journal = await f.open()
  let id = ''
  await enqueue('cloud:req:1', journal, '检查', () => {}, async (_save,c) => {
    id = c.jobId
    expect(c.credentials!(10,'req:1')).toEqual({ leaseId:'private-id',leaseToken:'private-token' })
    expect(() => c.credentials!(11,'req:1')).toThrow('租约')
    await vi.advanceTimersByTimeAsync(21_000)
    return {pending:{...emptyPending,text:'已通过'}}
  })
  f.recover(); await Promise.resolve()
  expect(f.actions).toEqual(['save','complete'])
  await expect(f.backend.command(0,'',id)).rejects.toThrow('LEASE_CREDENTIAL_INVALID')
  expect(JSON.parse(f.body()).pending.text).toBe('已通过')
})

it('业务失败保留已落盘分支，CAS 失败不推进结果或再次终结', async () => {
  const f = fixture(), journal = await f.open()
  await expect(enqueue('cloud:req:1', journal, '并行', () => {}, async save => {
    const plan = resolvePlan({teamId:10,cloud:true,actors:[{id:1,teamId:10,displayName:'负责人',role:'owner',kind:'human',enabled:true}],
      squads:[],workflows:[],requirement:{id:1,squadId:0,workflowId:0}}, {workflow:'signed'})
    const run = start(plan,JSON.stringify({title:'需求',scope:'',implementation:'',acceptance:'核验',children:[]}))
    await save({run, pending: { ...emptyPending,text:'分支一已完成' } }); throw Error('分支二失败')
  })).rejects.toThrow('分支二失败')
  expect(JSON.parse(f.body())).toMatchObject({ job:{status:'interrupted'}, pending:{text:'分支一已完成'} })
  expect(f.actions).toEqual(['save','save','interrupt'])
  const reopened = await f.open()
  await expect(enqueue('cloud:req:1', reopened, '复验', () => {}, async () => {
    f.conflict(); return {pending:{...emptyPending,text:'冲突结果'}}
  })).rejects.toThrow('CAS_CONFLICT')
  expect(f.actions.at(-1)).toBe('save')
  expect(f.body()).not.toContain('冲突结果')
})
