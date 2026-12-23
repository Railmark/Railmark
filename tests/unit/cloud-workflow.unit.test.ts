import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import {
  cloudWorkflowRecordCommand,
  createCloudWorkflowBackend,
  sanitizeCloudCheckpoint,
  serializeCloudWorkflowRecord,
} from '@/lib/cloud/workflow-record-repository'
import type { Delivery } from '@/lib/mygo'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'
import {
  deliveryId,
  products,
  recheckCloud,
  targetKey,
  targetOf,
} from '@/lib/orchestration/delivery'
import { sha256Hex } from '@/lib/orchestration/hash'
import { openJournal, WorkflowLocked } from '@/lib/orchestration/journal'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const rpcMock = vi.fn()
vi.mock('@/lib/cloud/supabase-client', () => ({
  getSupabase: () => ({ rpc: (...args: unknown[]) => {
    const result = Promise.resolve(rpcMock(...args))
    return Object.assign(result, { abortSignal: () => result })
  } }),
  isSupabaseConfigured: () => true,
}))

const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
const coderBot: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const testerBot: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

const snapshot = JSON.stringify({ title: '云端编排', scope: '国内', implementation: '', acceptance: 'AC1 闭环', children: [] })
const signed: Handoff = {
  requirementId: 99, revision: 2, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
}

function makeDelivery(projectId: number, directoryId: number, group = 'backend', bindingState?: Delivery['bindingState']): Delivery {
  return {
    projectId, directoryId, projectName: 'proj-' + projectId, path: '/local/' + directoryId,
    group, state: 'todo', branch: 'feat/cloud', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

function buildCloudRunToReview(devDelivery: Delivery) {
  const ctx: Context = {
    teamId: 10, cloud: true, actors: [owner, coderBot, testerBot], squads: [], workflows: [],
    requirement: { id: 99, squadId: 0, workflowId: 0, projects: [devDelivery] },
  }
  const env: Environment = {
    snapshot, actors: ctx.actors, history: [signed], cloud: true, localExecution: true, userId: 'u1', projects: [devDelivery],
  }
  let run = advance(start(resolvePlan(ctx, { workflow: 'signed' }), snapshot), env, { kind: 'freeze' })
  run = advance(run, env, { kind: 'pass', text: '任务拆解' })
  const result = {
    artifact: '20261222-123456',
    digest: sha256Hex('delivered-diff-v1'),
    directory: '/Users/alice/private/automation/20261222-123456',
    branch: 'feat/cloud',
    baseCommit: '0123456789abcdef0123456789abcdef01234567',
    summary: '完成改动',
    changes: [{ path: 'src/app.ts', status: 'M' }],
    moreChanges: false,
  }
  run = advance(run, env, { kind: 'edit', product: { target: targetOf(devDelivery, true), result }, text: '改动' })
  run = advance(run, env, { kind: 'pass', text: '研发提交' })
  const check = { artifact: result.artifact, digest: result.digest, base: result.baseCommit, status: 'passed', report: 'AC1 passed', diff: '+ok' }
  run = advance(run, env, { kind: 'verify', check, text: '通过' })
  run = advance(run, env, { kind: 'pass', text: '测试完成', evidence: { AC1: '实测通过' } })
  return { run, result, check, env }
}

describe('Phase 1-B 云端编排与跨设备隔离', () => {
  beforeEach(() => {
    rpcMock.mockReset()
  })

  it('sha256Hex 与 Node crypto SHA-256 在空串、ASCII 与 UTF-8 上完全一致', () => {
    for (const sample of ['', 'abc', 'Railmark 云端编排快照 v2', snapshot]) {
      expect(sha256Hex(sample)).toBe(createHash('sha256').update(sample, 'utf8').digest('hex'))
    }
  })

  it('云端 openJournal 支持 CAS 冲突拦截、租约锁定、轻量探针与旧缓存脱敏迁移', async () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const { run } = buildCloudRunToReview(devA)
    expect(run.log.find(e => e.kind === 'verify')?.check?.diff).toBe('')
    const dirtyCheck = {
      artifact: '20261222-123456', digest: sha256Hex('delivered-diff-v1'), base: '0123456789abcdef0123456789abcdef01234567',
      status: 'passed', report: 'AC1 passed', diff: 'diff --git a/secret.ts b/secret.ts\n+SECRET_KEY',
    }
    const dirtyCheckpoint: Checkpoint = {
      policy: { workflow: 'signed' },
      run: {
        ...run,
        plan: { ...run.plan, targets: [{ projectId: 42, directoryId: 7, projectName: 'proj-42', branch: 'feat/cloud', group: 'backend' }] },
        log: run.log.map(e => ({
          ...e,
          ...(e.check ? { check: dirtyCheck } : {}),
          ...(e.product ? {
            product: {
              ...e.product,
              target: { ...e.product.target, directoryId: 7 },
              result: { ...e.product.result, directory: '/Users/alice/secret/copy' },
              check: dirtyCheck,
            },
          } : {}),
        })),
      },
      previous: [{
        ...run,
        log: run.log.map(e => ({
          ...e,
          ...(e.check ? { check: dirtyCheck } : {}),
          ...(e.product ? {
            product: {
              ...e.product,
              target: { ...e.product.target, directoryId: 9 },
              result: { ...e.product.result, directory: '/Users/bob/secret' },
              check: dirtyCheck,
            },
          } : {}),
        })),
      }],
    }

    const sanitized = sanitizeCloudCheckpoint(dirtyCheckpoint)
    const serialized = serializeCloudWorkflowRecord(dirtyCheckpoint, false)
    expect(serialized).not.toContain('/Users/alice')
    expect(serialized).not.toContain('/Users/bob')
    expect(serialized).not.toContain('SECRET_KEY')
    expect(sanitized.run?.plan.targets?.[0].directoryId).toBe(0)
    expect(sanitized.run?.log.find(e => e.product)?.product?.result.directory).toBe('')
    expect(sanitized.run?.log.find(e => e.product)?.product?.target.directoryId).toBe(0)
    for (const check of [sanitized.run?.log.find(e => e.product)?.product?.check, sanitized.run?.log.find(e => e.check)?.check]) {
      expect(check).toMatchObject({ status: 'passed', diff: '', artifact: dirtyCheck.artifact, digest: dirtyCheck.digest })
      expect(check?.report).not.toContain('AC1 passed')
    }
    expect(sanitized.previous?.[0].log.find(e => e.product)?.product?.result.directory).toBe('')
    expect(sanitized.previous?.[0].log.find(e => e.product)?.product?.target.directoryId).toBe(0)
    expect(sanitized.previous?.[0].log.find(e => e.product)?.product?.check?.diff).toBe('')
    expect(sanitized.previous?.[0].log.find(e => e.check)?.check?.diff).toBe('')

    const store = new Map<string, string>([['cloud:req:99', JSON.stringify(dirtyCheckpoint)]])
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    }
    let remote = { revision: 0, body: '', locked: false }
    const uploadedBodies: string[] = []
    const makeBackend = () => ({
      key: 'req:99',
      serialize: serializeCloudWorkflowRecord,
      command: async (expected: number, body: string, _owner: string) => {
        if (!body) return { ...remote, body: expected < 0 ? '' : remote.body }
        if (remote.locked) throw Error('其他窗口正在执行此任务')
        if (expected !== remote.revision) throw Error('其他窗口已修改编排，请重新打开需求')
        uploadedBodies.push(body)
        remote = { ...remote, revision: remote.revision + 1, body }
        return { locked: false, revision: remote.revision, body: '' }
      },
    })

    const j = await openJournal(storage, 'cloud:req:99', makeBackend())
    expect(uploadedBodies).toHaveLength(1)
    expect(uploadedBodies[0]).not.toContain('/Users/alice')
    expect(uploadedBodies[0]).not.toContain('SECRET_KEY')
    expect(uploadedBodies[0]).not.toContain('"directoryId":7')
    expect(uploadedBodies[0]).toContain('"artifact":"20261222-123456"')
    expect(uploadedBodies[0]).not.toContain('AC1 passed')
    expect(store.has('cloud:req:99')).toBe(false)

    // Probe (-1) detects external update; locked state raises WorkflowLocked.
    const stale = await openJournal(storage, 'cloud:req:99', makeBackend())
    await j.save(j.current(), { ...j.current(), policy: { workflow: 'light' } })
    expect(await stale.changed()).toBe(true)
    await expect(stale.save(stale.current(), { ...stale.current(), policy: { workflow: 'full' } })).rejects.toThrow('修改')
    remote.locked = true
    await expect(openJournal(storage, 'cloud:req:99', makeBackend())).rejects.toBeInstanceOf(WorkflowLocked)

    // Race condition during migration: remote created between initial read and expected=0 insert must never be overwritten.
    const raceStore = new Map<string, string>([['cloud:req:100', JSON.stringify({ policy: { workflow: 'light' } })]])
    const raceStorage = {
      getItem: (k: string) => raceStore.get(k) ?? null,
      setItem: (k: string, v: string) => { raceStore.set(k, v) },
      removeItem: (k: string) => { raceStore.delete(k) },
    }
    let reads = 0
    const winnerBody = JSON.stringify({ policy: { workflow: 'full' } })
    const raceJournal = await openJournal(raceStorage, 'cloud:req:100', {
      key: 'req:100',
      serialize: serializeCloudWorkflowRecord,
      command: async (expected, body) => {
        if (!body) {
          reads++
          return reads === 1 ? { revision: 0, body: '', locked: false } : { revision: 1, body: winnerBody, locked: false }
        }
        expect(expected).toBe(0)
        throw Error('其他窗口已修改编排，请重新打开需求')
      },
    })
    expect(raceJournal.current().policy.workflow).toBe('full')
    expect(raceStore.has('cloud:req:100')).toBe(true)
  })

  it('cloudWorkflowRecordCommand 在 scope token 过期时拒绝读写', async () => {
    rpcMock.mockResolvedValue({ data: { revision: 1, body: '{}', locked: false }, error: null })
    const backend = createCloudWorkflowBackend(10, 'req:99', -1)
    await expect(backend.command(0, '', '')).rejects.toThrow('工作区已切换')
    expect(rpcMock).not.toHaveBeenCalled()
    await expect(cloudWorkflowRecordCommand(10, 'req:99', 0, '', '', -1)).rejects.toThrow('工作区已切换')
  })

  it('跨设备 (projectId, group) 键在机器 A/B 与 Web 间一致，且不冲突于未绑定项目或本地多目录', () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const devB = makeDelivery(42, 19, 'backend', 'auto')
    const web = makeDelivery(42, 0, 'backend')
    const otherWeb = makeDelivery(43, 0, 'backend')
    expect(deliveryId(devA, true)).toBe(deliveryId(devB, true))
    expect(deliveryId(devB, true)).toBe(deliveryId(web, true))
    expect(targetKey(devA, true)).toBe(targetKey(devB, true))
    expect(targetKey(devB, true)).toBe(targetKey(web, true))
    expect(deliveryId(web, true)).not.toBe(deliveryId(otherWeb, true))

    // Local space defaults to [directoryId, group] even when projectId is set.
    const local1 = makeDelivery(42, 1, 'backend')
    const local2 = makeDelivery(42, 2, 'backend')
    expect(deliveryId(local1)).toBe(JSON.stringify([1, 'backend']))
    expect(deliveryId(local1)).not.toBe(deliveryId(local2))
    expect(deliveryId(devA, true)).toBe(JSON.stringify(['project', 42, 'backend']))
    const legacyLocal = { directoryId: 1, projectName: 'legacy', branch: 'main', group: 'backend' }
    expect(deliveryId(legacyLocal)).toBe(deliveryId(local1))
  })

  it('异机/Web 无需本机副本，但仅有客户端摘要不能代替可信回执', async () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const devB = makeDelivery(42, 19, 'backend', 'auto')
    const web = makeDelivery(42, 0, 'backend')
    const { run, env } = buildCloudRunToReview(devA)

    expect(products(run).get(deliveryId(devB, true))?.result.directory).toBe('')
    expect(products(run).get(deliveryId(web, true))?.target.directoryId).toBe(0)

    const verifySpy = vi.fn()
    // Web review: no local artifact, no local verifyWorkflow call required.
    await recheckCloud(run, undefined, [web], undefined, verifySpy, false)
    expect(verifySpy).not.toHaveBeenCalled()
    expect(() => advance(run, { ...env, localExecution: false, projects: [web] }, { kind: 'pass', text: 'Web 验收通过' }))
      .toThrow('服务端')

    // Machine B with confirmed missing probe passes cleanly without calling verifyWorkflow.
    const missingMap = new Map([['20261222-123456', { artifact: '20261222-123456', state: 'missing' as const }]])
    await recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devB], missingMap, verifySpy, true)
    expect(verifySpy).not.toHaveBeenCalled()

    // Tampered digest (ignored by products -> missing verification), tampered base (checkMatches), or failed check must fail immediately.
    const tamperedDigest = { ...run, log: run.log.map(e => e.check ? { ...e, check: { ...e.check, digest: 'tampered' } } : e) }
    await expect(recheckCloud(tamperedDigest, undefined, [web], undefined, verifySpy, false)).rejects.toThrow(/尚未核验|不一致/)
    const tamperedBase = { ...run, log: run.log.map(e => e.check ? { ...e, check: { ...e.check, base: 'tampered-base' } } : e) }
    await expect(recheckCloud(tamperedBase, undefined, [web], undefined, verifySpy, false)).rejects.toThrow(/格式无效|不一致/)
    const failedCheck = { ...run, log: run.log.map(e => e.check ? { ...e, check: { ...e.check, status: 'failed' } } : e) }
    await expect(recheckCloud(failedCheck, undefined, [web], undefined, verifySpy, false)).rejects.toThrow('验证失败')
  })
})
