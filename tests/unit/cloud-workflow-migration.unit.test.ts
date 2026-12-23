import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import {
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  createCloudWorkflowBackend,
} from '@/lib/cloud/workflow-record-repository'
import { makeDelivery, memStorage } from './cloud-workflow-migration-fixtures'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'
import { deliveryId } from '@/lib/orchestration/delivery'
import { openJournal } from '@/lib/orchestration/journal'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const rpcMock = vi.fn()
vi.mock('@/lib/cloud/supabase-client', () => ({
  getSupabase: () => ({ rpc: (...args: unknown[]) => { const p = rpcMock(...args); return Object.assign(Promise.resolve(p), { abortSignal: () => p }) } }),
  isSupabaseConfigured: () => true,
}))

const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
const coderA: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'CoderA', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const coderB: TeamActor = { id: 4, teamId: 10, kind: 'bot', displayName: 'CoderB', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const tester: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

const snapshot = JSON.stringify({ title: '历史迁移', scope: '国内', implementation: '', acceptance: 'AC1 兼容通过', children: [] })
const signed: Handoff = {
  requirementId: 88, revision: 1, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
}

// Build an authentic HEAD 631b69a checkpoint: no schemaVersion, no plan.cloud,
// no projectId on Target, legacy deliveryId = JSON.stringify([directoryId, group]).
function build631b69aArchive(options: { sensitive?: boolean, multiSameGroup?: boolean } = {}): Checkpoint {
  const legacyA = { directoryId: 7, projectName: 'orders-api', branch: 'feat/legacy', group: 'backend' }
  const legacyB = { directoryId: 8, projectName: 'billing-api', branch: 'feat/legacy', group: 'backend' }
  const targets = options.multiSameGroup ? [legacyA, legacyB] : [legacyA]
  const keyA = JSON.stringify([7, 'backend'])
  const keyB = JSON.stringify([8, 'backend'])

  const ctx: Context = {
    teamId: 10, cloud: false, actors: [owner, coderA, coderB, tester], squads: [], workflows: [],
    requirement: {
      id: 88, squadId: 0, workflowId: 0,
      projects: targets.map(t => ({ ...t, projectId: 0, path: '', state: 'todo', baseBranch: 'main', pushTarget: '', conflicts: [] })),
    },
  }
  const policyTargetActors = options.multiSameGroup ? { [keyA]: 2, [keyB]: 4 } : { [keyA]: 2 }
  const plan = resolvePlan(ctx, { workflow: 'signed', targetActors: policyTargetActors })
  // Strip cloud flag and projectId to match exact 631b69a persisted JSON.
  const legacyPlan = { ...plan, cloud: undefined as unknown as boolean, targets }
  const run = start(legacyPlan, snapshot)
  run.revision = 1
  run.cursor = legacyPlan.steps.findIndex(s => s.slot === 'coder')
  run.log = [
    { step: legacyPlan.steps[0], round: 1, at: '2026-12-01T10:00:00Z', kind: 'freeze', by: '产品', text: '已确认 v1 · 确认', operatorId: 1 },
    {
      step: legacyPlan.steps[run.cursor], round: 1, at: '2026-12-01T10:05:00Z', kind: 'edit', by: 'CoderA',
      text: options.sensitive ? 'Edited /Users/alice/secret/orders.ts token=sk-secret1234567890' : '更新 orders 接口',
      product: {
        target: legacyA,
        result: {
          artifact: '20261201-1', digest: 'a'.repeat(64),
          directory: options.sensitive ? '/Users/alice/private/copy' : '',
          branch: 'feat/legacy', baseCommit: 'b'.repeat(40), summary: '完成订单变更',
          changes: [{ path: 'src/orders.ts', status: 'M' }], moreChanges: false,
        },
        check: {
          artifact: '20261201-1', digest: 'a'.repeat(64), base: 'b'.repeat(40),
          status: 'passed', report: 'AC1 passed', diff: options.sensitive ? 'diff --git a/a b/a\n+secret' : '',
        },
      },
      contracts: options.multiSameGroup ? { [keyA]: 'orderId:string', [keyB]: 'orderId:string' } : { [keyA]: 'orderId:string' },
      evidence: options.multiSameGroup ? { [keyA]: 'commit-a', [keyB]: 'commit-b' } : { [keyA]: 'commit-a' },
      output: {
        kind: 'changes', producer: 'coder', round: 1, revision: 1,
        contracts: { [keyA]: 'orderId:string' },
        items: [{ id: 'coder', text: '变更汇总' }, { id: keyA, text: 'commit-a' }],
      },
    },
  ]

  return {
    policy: { workflow: 'signed', targetActors: policyTargetActors },
    run,
    previous: [{ ...run, log: [...run.log] }],
    pending: {
      text: options.sensitive ? '草稿含 sk-live-998877665544332211' : '待提交说明',
      contracts: options.multiSameGroup ? { [keyA]: 'orderId:string', [keyB]: 'orderId:string' } : { [keyA]: 'orderId:string' },
      evidence: options.multiSameGroup ? { [keyA]: 'ev-a', [keyB]: 'ev-b' } : { [keyA]: 'ev-a' },
      resolutions: {},
    },
  }
}

describe('Phase 1-B-F1 任务 B：631b69a 历史存档兼容、多仓映射、冻结与 CAS 竞争', () => {
  beforeEach(() => { rpcMock.mockReset() })

  it('基于 631b69a 真实结构唯一映射所有旧键并隔离为非受信归档', async () => {
    const trustedA = makeDelivery(42, 7, 'orders-api', 'backend', 'manual')
    const trustedB = makeDelivery(43, 8, 'billing-api', 'backend', 'auto')
    const legacy = build631b69aArchive({ multiSameGroup: true })
    const storage = memStorage({ 'cloud:req:88': JSON.stringify(legacy) })

    const uploaded: string[] = []
    let activeBody = ''
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: Number(!!activeBody), body: activeBody }, error: null }
      if (fn === 'workflow_draft_save' && params.p_expected === 0) {
        activeBody = String(params.p_body)
        return { data: { revision: 1, body: activeBody }, error: null }
      }
      if (fn === 'workflow_history_import') {
        const body = JSON.parse(String(params.p_body))
        if (body.job || body.run.runId || !body.run.plan.cloud) throw Error('INVALID_ARCHIVE')
        uploaded.push(String(params.p_body))
        return { data: { archiveId: 1, importedAt: '2026-12-01T11:00:00Z' }, error: null }
      }
      throw Error('unexpected rpc ' + fn)
    })

    const backend = createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [trustedA, trustedB] })
    const journal = await openJournal(storage, 'cloud:req:88', backend)

    expect(journal.readOnly).toBe(false)
    expect(journal.migrationStatus).toBe('migrated')
    expect(storage.map.has('cloud:req:88')).toBe(false)
    expect(uploaded).toHaveLength(1)

    const cloudKeyA = deliveryId(trustedA, true)
    const cloudKeyB = deliveryId(trustedB, true)
    const dto = JSON.parse(uploaded[0])
    expect(dto.schemaVersion).toBe(CLOUD_WORKFLOW_SCHEMA_VERSION)
    expect(dto.policy.targetActors).toEqual({ [cloudKeyA]: 2, [cloudKeyB]: 4 })
    expect(dto.run.plan.targets.map((t: { projectId: number, directoryId: number }) => [t.projectId, t.directoryId]))
      .toEqual([[42, 0], [43, 0]])
    expect(dto.run.plan.steps.find((s: { slot: string }) => s.slot === 'coder').targetActors)
      .toEqual({ [cloudKeyA]: 2, [cloudKeyB]: 4 })
    expect(dto.run.log[1].product.target.projectId).toBe(42)
    expect(dto.run.log[1].contracts).toEqual({ [cloudKeyA]: 'orderId:string', [cloudKeyB]: 'orderId:string' })
    expect(dto.run.log[1].evidence).toEqual({ [cloudKeyA]: 'commit-a', [cloudKeyB]: 'commit-b' })
    expect(dto.run.log[1].output.items.some((i: { id: string }) => i.id === cloudKeyA)).toBe(true)
    expect(dto.pending.contracts).toEqual({ [cloudKeyA]: 'orderId:string', [cloudKeyB]: 'orderId:string' })
    expect(dto.pending.evidence).toEqual({ [cloudKeyA]: 'ev-a', [cloudKeyB]: 'ev-b' })
    expect(dto.previous[0].plan.targets[0].projectId).toBe(42)

    expect(dto.run.log[1].product.result.artifact).toBe('20261201-1')
    const reopened = await openJournal(storage, 'cloud:req:88', backend)
    expect(reopened.current().policy.targetActors).toEqual(dto.policy.targetActors)
    expect(reopened.current().run).toBeUndefined()
    expect(journal.current().run).toBeUndefined()
  })

  it('同组多仓无法唯一映射时拒绝猜测或合并，保留原始记录与 localStorage 并以只读历史打开', async () => {
    const webA = makeDelivery(42, 0, 'orders-api', 'backend')
    const webB = makeDelivery(43, 0, 'billing-api', 'backend')
    const legacy = build631b69aArchive({ multiSameGroup: false })
    const raw = JSON.stringify(legacy)
    const storage = memStorage({ 'cloud:req:88': raw })

    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      throw Error('should never write unmappable legacy record: ' + fn)
    })

    const journal = await openJournal(storage, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [webA, webB] }))
    expect(journal.readOnly).toBe(true)
    expect(journal.migrationStatus).toBe('read_only_unmappable')
    expect(journal.notice).toContain('无法唯一映射')
    expect(storage.map.get('cloud:req:88')).toBe(raw)
    expect(() => journal.save(journal.current(), { ...journal.current(), policy: { workflow: 'light' } })).toThrow('无法唯一映射')
    expect(rpcMock).toHaveBeenCalledTimes(1)

    const legacyTwo = build631b69aArchive({ multiSameGroup: true })
    const storageTwo = memStorage({ 'cloud:req:88': JSON.stringify(legacyTwo) })
    const jCollision = await openJournal(storageTwo, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [webA] }))
    expect(jCollision.readOnly).toBe(true)
    expect(jCollision.migrationStatus).toBe('read_only_unmappable')
    expect(storageTwo.map.has('cloud:req:88')).toBe(true)
  })

  it('冻结需求（已取消/已发布）的本地旧缓存不触发写 RPC，只读恢复且保留 localStorage', async () => {
    const trustedA = makeDelivery(42, 7, 'orders-api', 'backend', 'manual')
    const raw = JSON.stringify(build631b69aArchive())
    const storage = memStorage({ 'cloud:req:88': raw })

    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      throw Error('frozen record must not issue write RPC: ' + fn)
    })

    const journal = await openJournal(storage, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [trustedA], frozen: true }))
    expect(journal.readOnly).toBe(true)
    expect(journal.migrationStatus).toBe('read_only_frozen')
    expect(journal.current().run?.log).toHaveLength(2)
    expect(storage.map.get('cloud:req:88')).toBe(raw)
    expect(rpcMock).toHaveBeenCalledTimes(1)
  })

  it('旧版个人敏感缓存不会自动共享给团队，须经显式确认脱敏后才 CAS 写入；CAS 竞争和失败均保留 localStorage', async () => {
    const trustedA = makeDelivery(42, 7, 'orders-api', 'backend', 'manual')
    const rawSensitive = JSON.stringify(build631b69aArchive({ sensitive: true }))
    const storage = memStorage({ 'cloud:req:88': rawSensitive })

    const uploaded: string[] = []
    let activeBody = ''
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: Number(!!activeBody), body: activeBody }, error: null }
      if (fn === 'workflow_draft_save' && params.p_expected === 0) {
        activeBody = String(params.p_body)
        return { data: { revision: 1, body: activeBody }, error: null }
      }
      if (fn === 'workflow_history_import') {
        const body = JSON.parse(String(params.p_body))
        if (body.job || body.run.runId || !body.run.plan.cloud) throw Error('INVALID_ARCHIVE')
        uploaded.push(String(params.p_body))
        return { data: { archiveId: 1, importedAt: '2026-12-01T11:00:00Z' }, error: null }
      }
      throw Error('unexpected rpc ' + fn)
    })

    const journal = await openJournal(storage, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [trustedA] }))
    expect(journal.readOnly).toBe(true)
    expect(journal.migrationStatus).toBe('read_only_sensitive')
    expect(uploaded).toHaveLength(0)
    expect(storage.map.get('cloud:req:88')).toBe(rawSensitive)
    expect(journal.confirmMigration).toBeTypeOf('function')

    // Explicit user confirmation sanitizes and uploads cleanly.
    await journal.confirmMigration!()
    expect(uploaded).toHaveLength(1)
    expect(uploaded[0]).not.toContain('/Users/alice')
    expect(uploaded[0]).not.toContain('sk-secret')
    expect(uploaded[0]).not.toContain('sk-live-')
    expect(uploaded[0]).not.toContain('diff --git')
    expect(journal.readOnly).toBe(false)
    expect(storage.map.has('cloud:req:88')).toBe(false)

    // CAS race: remote wins and localStorage is preserved.
    const raceStorage = memStorage({ 'cloud:req:88': JSON.stringify(build631b69aArchive()) })
    let reads = 0
    const remoteBody = JSON.stringify({ schemaVersion: 1, policy: { workflow: 'full' } })
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') {
        reads++
        return { data: { locked: false, revision: reads === 1 ? 0 : 1, body: reads === 1 ? '' : remoteBody }, error: null }
      }
      if (fn === 'workflow_history_import') return { data: { archiveId: 2, importedAt: '2026-12-01T11:00:00Z' }, error: null }
      throw Error('unexpected ' + fn)
    })
    const raceJournal = await openJournal(raceStorage, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [trustedA] }))
    expect(raceJournal.current().policy.workflow).toBe('full')
    expect(raceStorage.map.has('cloud:req:88')).toBe(true)

    const failStorage = memStorage({ 'cloud:req:88': JSON.stringify(build631b69aArchive()) })
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      if (fn === 'workflow_history_import') return { data: null, error: new Error('network down') }
      throw Error('unexpected ' + fn)
    })
    const failed = await openJournal(failStorage, 'cloud:req:88', createCloudWorkflowBackend(10, 'req:88', undefined, { targets: [trustedA] }))
    expect(failed.readOnly).toBe(true)
    await expect(failed.confirmMigration!()).rejects.toThrow('network down')
    expect(failStorage.map.has('cloud:req:88')).toBe(true)
  })

  it('本地 SQLite 编排历史行为不退化，保留完整本地路径、Diff 与 directoryId', async () => {
    const legacy = build631b69aArchive({ sensitive: true })
    const key = 'railmark.workflow.v1:desktop:local-space:req:88'
    const storage = memStorage({ [key]: JSON.stringify(legacy) })
    let sqliteBody = ''
    let rev = 0
    const j = await openJournal(storage, key, 'local-space', async (_space, _k, expected, body) => {
      if (!body) return { locked: false, revision: rev, body: sqliteBody }
      expect(expected).toBe(rev)
      sqliteBody = body
      rev += 1
      return { locked: false, revision: rev, body: '' }
    })
    expect(j.readOnly).toBe(false)
    expect(sqliteBody).toContain('/Users/alice/private/copy')
    expect(sqliteBody).toContain('diff --git a/a b/a')
    expect(j.current().run?.plan.targets?.[0].directoryId).toBe(7)
    expect(j.current().run?.log[1].product?.result.directory).toBe('/Users/alice/private/copy')
    const env: Environment = { snapshot, actors: [owner, coderA, tester], history: [signed], cloud: false }
    expect(env.cloud).toBe(false)
  })
})
