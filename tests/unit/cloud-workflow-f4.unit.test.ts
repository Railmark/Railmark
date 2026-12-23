import { describe, expect, it, vi } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import type { Delivery } from '@/lib/mygo'
import { validateDeliveryAndAcceptance, type TrustedReceipt } from '@/lib/orchestration/acceptance'
import {
  deliveryId,
  products,
  recheckCloud,
  resolveEditArtifact,
  targetOf,
  toArtifactProbeMap,
} from '@/lib/orchestration/delivery'
import { sha256Hex } from '@/lib/orchestration/hash'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { advance, start, type Environment } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
const coderBot: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const testerBot: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

const snapshot = JSON.stringify({ title: 'F4 闭环', scope: '国内', implementation: '', acceptance: 'AC1 闭环\nAC2 证据完整', children: [] })
const snapHash = sha256Hex(snapshot)
const signed: Handoff = {
  requirementId: 99, revision: 2, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
}

const OID_1 = '0123456789abcdef0123456789abcdef01234567'
const OID_2 = 'fedcba9876543210fedcba9876543210fedcba98'
const DIG_1 = sha256Hex('diff-v1')
const DIG_2 = sha256Hex('diff-v2')

function makeDelivery(projectId: number, directoryId: number, group = 'backend', bindingState?: Delivery['bindingState']): Delivery {
  return {
    projectId, directoryId, projectName: 'repo-' + projectId, path: '/local/' + directoryId,
    group, state: 'todo', branch: 'feat/f4', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

function makeTrusted(overrides: Partial<TrustedReceipt> & Pick<TrustedReceipt, 'eventKind' | 'stepId' | 'round'>): TrustedReceipt {
  return { actorId: 1, handoffRevision: 2, transportHash: snapHash, signedSourceHash: 'a'.repeat(64),
    teamId: 10, recordKey: 'req:99', requirementId: 99, runId: 'fixture', confirmEventId: 19, epoch: 1, ...overrides }
}

function buildReviewRun(deliveries: Delivery[], options?: { manualOnly?: boolean; checks?: Record<number, 'passed' | 'manual' | 'failed'> }) {
  const ctx: Context = {
    teamId: 10, cloud: true, actors: [owner, coderBot, testerBot], squads: [], workflows: [],
    requirement: { id: 99, squadId: 0, workflowId: 0, projects: deliveries },
  }
  const env: Environment = {
    snapshot, actors: ctx.actors, history: [signed], cloud: true, localExecution: true, userId: 'u1', projects: deliveries,
  }
  let run = advance(start(resolvePlan(ctx, { workflow: 'signed' }), snapshot), env, { kind: 'freeze' })
  run = { ...run, runId: 'fixture' }
  run = advance(run, env, { kind: 'pass', text: '任务拆解' })
  if (deliveries.length > 1) run = advance(run, env, { kind: 'pass', text: 'page:number' })
  if (options?.manualOnly) {
    const contracts = deliveries.length > 1
      ? Object.fromEntries(deliveries.map(d => [deliveryId(d, true), 'page:number']))
      : undefined
    const evidence = deliveries.length > 1
      ? Object.fromEntries(deliveries.map(d => [deliveryId(d, true), 'PR #123']))
      : undefined
    run = advance(run, env, { kind: 'pass', text: '人工交付 PR #123', contracts, evidence })
    run = advance(run, env, { kind: 'pass', text: '测试完成', evidence: { AC1: '人工核对 1', AC2: '人工核对 2' } })
    return { run, env, trusted: [
      makeTrusted({ id: 1, eventKind: 'freeze', stepId: 'freeze', round: 1 }),
      ...deliveries.map(d => makeTrusted({ eventKind: 'manual_delivery', stepId: 'coder', round: 1, projectId: d.projectId, groupName: d.group, branch: d.branch })),
      makeTrusted({ eventKind: 'tester_pass', stepId: 'tester', round: 1 }),
    ] }
  }
  const trusted: TrustedReceipt[] = [makeTrusted({ id: 1, eventKind: 'freeze', stepId: 'freeze', round: 1 })]
  let seq = 2
  const contracts = deliveries.length > 1 ? Object.fromEntries(deliveries.map(d => [deliveryId(d, true), 'page:number'])) : undefined
  for (const d of deliveries) {
    const artifact = `20261223-${d.projectId}`
    const result = {
      artifact, digest: DIG_1, directory: '', branch: d.branch, baseCommit: OID_1,
      summary: '改动', changes: [{ path: 'src/a.ts', status: 'M' }], moreChanges: false,
    }
    run = advance(run, env, { kind: 'edit', product: { target: targetOf(d, true), result }, text: 'edit ' + d.projectId })
    trusted.push(makeTrusted({
      id: seq++, eventKind: 'delivery_product', stepId: 'coder', round: 1,
      projectId: d.projectId, groupName: d.group, branch: d.branch, artifact, digest: DIG_1, baseCommit: OID_1,
    }))
  }
  run = advance(run, env, { kind: 'pass', text: '研发完成', contracts })
  for (const d of deliveries) {
    const artifact = `20261223-${d.projectId}`
    const status = options?.checks?.[d.projectId] ?? 'passed'
    const check = { artifact, digest: DIG_1, base: OID_1, status, report: 'ok', diff: '' }
    run = advance(run, env, { kind: 'verify', check, text: status })
    trusted.push(makeTrusted({
      id: seq++, eventKind: 'verify_receipt', stepId: 'tester', round: 1,
      projectId: d.projectId, groupName: d.group, branch: d.branch, artifact, digest: DIG_1, baseCommit: OID_1, status,
    }))
  }
  if (!deliveries.some(d => (options?.checks?.[d.projectId] ?? 'passed') === 'failed')) {
    run = advance(run, env, { kind: 'pass', text: '测试完成', evidence: { AC1: '实测通过', AC2: '证据齐备' } })
    trusted.push(makeTrusted({ id: seq++, eventKind: 'tester_pass', stepId: 'tester', round: 1 }))
  }
  return { run, env, trusted }
}

describe('Phase 1-B-F4 跨设备验收与回执链闭环', () => {
  it('1 & 2: A 机交付后 B 机无副本与 Web 端可凭完整可信回执验收，本机有副本必调 verifyWorkflow', async () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const devB = makeDelivery(42, 19, 'backend', 'auto')
    const web = makeDelivery(42, 0, 'backend')
    const { run, env, trusted } = buildReviewRun([devA])

    // Web review: no local copy, full trusted receipts pass.
    const webRes = validateDeliveryAndAcceptance(run, { ...env, localExecution: false, projects: [web] }, {
      stage: 'review', desktop: false, projects: [web], trustedReceipts: trusted, requireTrustedReceipts: true,
    })
    expect(webRes.ok).toBe(true)
    const verifySpy = vi.fn(async () => ({
      artifact: '20261223-42', digest: DIG_1, base: OID_1, status: 'manual', report: 'git diff --check ok', diff: '',
    }))
    await recheckCloud(run, undefined, [web], undefined, verifySpy, false)
    expect(verifySpy).not.toHaveBeenCalled()

    // Machine B missing copy: does not call verifyWorkflow.
    const missing = toArtifactProbeMap([{ artifact: '20261223-42', state: 'missing' }])
    await recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devB], missing, verifySpy, true)
    expect(verifySpy).not.toHaveBeenCalled()

    // Machine A present copy: MUST call verifyWorkflow.
    const present = toArtifactProbeMap([{ artifact: '20261223-42', state: 'present' }])
    await recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devA], present, verifySpy, true)
    expect(verifySpy).toHaveBeenCalledTimes(1)
  })

  it('3: 本机有副本但解绑、凭据丢失、探测异常、摘要不一致均必须阻断', async () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const unbound = makeDelivery(42, 0, 'backend')
    const { run } = buildReviewRun([devA])
    const verifySpy = vi.fn()

    const present = toArtifactProbeMap([{ artifact: '20261223-42', state: 'present' }])
    await expect(recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [unbound], present, verifySpy, true)).rejects.toThrow('绑定')

    const invalid = toArtifactProbeMap([{ artifact: '20261223-42', state: 'invalid', reason: '本机副本凭据丢失' }])
    await expect(recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devA], invalid, verifySpy, true)).rejects.toThrow('凭据丢失')

    const unavailable = toArtifactProbeMap([{ artifact: '20261223-42', state: 'unavailable', reason: 'EACCES' }])
    await expect(recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devA], unavailable, verifySpy, true)).rejects.toThrow('EACCES')

    const mismatchSpy = vi.fn(async () => ({
      artifact: '20261223-42', digest: DIG_2, base: OID_1, status: 'manual', report: 'mismatch', diff: '',
    }))
    await expect(recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [devA], present, mismatchSpy, true)).rejects.toThrow('不一致')
  })

  it('4 & 5: 双方同时缺失 digest/baseCommit 或非 tester 节点生成的 check 均不能通过', () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const { run, env } = buildReviewRun([devA])

    const emptyBoth = {
      ...run,
      log: run.log.map(e => ({
        ...e,
        ...(e.product ? { product: { ...e.product, result: { ...e.product.result, digest: '', baseCommit: '' } } } : {}),
        ...(e.check ? { check: { ...e.check, digest: '', base: '' } } : {}),
      })),
    }
    expect(validateDeliveryAndAcceptance(emptyBoth, env, { stage: 'review' }).ok).toBe(false)

    const nonTesterCheck = {
      ...run,
      log: run.log.map(e => e.check ? { ...e, kind: 'draft' as const, step: { ...e.step, id: 'coder', slot: 'coder' as const } } : e),
    }
    expect(products(nonTesterCheck).get(deliveryId(devA, true))?.check).toBeUndefined()
    expect(validateDeliveryAndAcceptance(nonTesterCheck, env, { stage: 'review' }).ok).toBe(false)
  })

  it('6: 删除 tester pass、缺失 AC 证据、使用旧轮次回执或服务端失败回执均阻断验收', () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const { run, env, trusted } = buildReviewRun([devA])

    const noTesterPass = { ...run, log: run.log.filter(e => !(e.kind === 'pass' && e.step.slot === 'tester')) }
    expect(validateDeliveryAndAcceptance(noTesterPass, env, { stage: 'review' }).ok).toBe(false)

    const missingEvidence = {
      ...run,
      log: run.log.map(e => e.kind === 'pass' && e.step.slot === 'tester' ? { ...e, evidence: { AC1: 'ok' } } : e),
    }
    expect(validateDeliveryAndAcceptance(missingEvidence, env, { stage: 'review' }).ok).toBe(false)

    // Trusted receipt from round 99 (old/wrong round) must fail.
    const wrongRoundTrusted = trusted.map(r => r.eventKind === 'verify_receipt' ? { ...r, round: 99 } : r)
    expect(validateDeliveryAndAcceptance(run, env, {
      stage: 'review', trustedReceipts: wrongRoundTrusted, requireTrustedReceipts: true,
    }).ok).toBe(false)

    // Server has a newer failed verify_receipt hidden from client JSON.
    const serverFailed = [...trusted, makeTrusted({
      id: 999, eventKind: 'verify_receipt', stepId: 'tester', round: 1,
      projectId: 42, groupName: 'backend', branch: 'feat/f4', artifact: '20261223-42', digest: DIG_1, baseCommit: OID_1, status: 'failed',
    })]
    expect(validateDeliveryAndAcceptance(run, env, {
      stage: 'review', trustedReceipts: serverFailed, requireTrustedReceipts: true,
    }).ok).toBe(false)
  })

  it('7 & 8: A 机交付后 B 机退回并显式确认重建，且失败交付摘要未变不得重新通过', () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const { run, env } = buildReviewRun([devA], { checks: { 42: 'failed' } })
    const failedRun = advance(run, env, { kind: 'reject', text: 'B 机退回修复' })
    const prior = products(failedRun, true).get(deliveryId(devA, true))!

    // Reuse blocked when missing on Machine B; regenerate blocked without explicit confirmation.
    expect(() => resolveEditArtifact('reuse', prior, { artifact: prior.result.artifact, state: 'missing' })).toThrow('原副本不在本机或已失效')
    expect(() => resolveEditArtifact('regenerate', prior, { artifact: prior.result.artifact, state: 'missing' }, false)).toThrow('确认')
    expect(resolveEditArtifact('regenerate', prior, { artifact: prior.result.artifact, state: 'missing' }, true)).toBe('')

    // New artifact ID with SAME digest as failed delivery cannot pass coder step.
    const sameDigest = advance(failedRun, env, {
      kind: 'edit',
      product: { target: targetOf(devA, true), result: { ...prior.result, artifact: '20261223-999', baseCommit: OID_2 } },
      text: '只换了 artifact',
    })
    expect(() => advance(sameDigest, env, { kind: 'pass', text: '伪修复' })).toThrow('修复')

    // New artifact ID with NEW digest passes coder, but invalidates prior receipt so tester must re-verify.
    const fixed = advance(failedRun, env, {
      kind: 'edit',
      product: { target: targetOf(devA, true), result: { ...prior.result, artifact: '20261223-1000', digest: DIG_2, baseCommit: OID_2 } },
      text: '真正修复',
    })
    const coderDone = advance(fixed, env, { kind: 'pass', text: '提交修复' })
    expect(products(coderDone).get(deliveryId(devA, true))?.check).toBeUndefined()
  })

  it('9: 多仓混合场景（一仓本机、一仓异机）独立判定，任一必须复验的目标异常即阻断', async () => {
    const repo1 = makeDelivery(1, 11, 'backend', 'manual')
    const repo2 = makeDelivery(2, 22, 'frontend', 'auto')
    const { run } = buildReviewRun([repo1, repo2])
    const probes = toArtifactProbeMap([
      { artifact: '20261223-1', state: 'present' },
      { artifact: '20261223-2', state: 'missing' },
    ])
    const verifySpy = vi.fn(async req => ({
      artifact: req.artifact, digest: DIG_1, base: OID_1, status: 'manual', report: 'ok', diff: '',
    }))
    await recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [repo1, repo2], probes, verifySpy, true)
    expect(verifySpy).toHaveBeenCalledTimes(1)
    expect(verifySpy.mock.calls[0][0].artifact).toBe('20261223-1')

    // Unbinding repo1 blocks even though repo2 is remote/missing.
    await expect(recheckCloud(run, { gitScope: 's', cloudTeamId: 10 }, [makeDelivery(1, 0, 'backend'), repo2], probes, verifySpy, true))
      .rejects.toThrow('repo-1')
  })

  it('10: 合法纯人工交付模式无需本机副本，凭明确人工凭据、AC 证据与 freeze 回执通过验收', () => {
    const manualRepo = makeDelivery(55, 0, 'docs')
    const { run, env, trusted } = buildReviewRun([manualRepo], { manualOnly: true })
    const res = validateDeliveryAndAcceptance(run, env, {
      stage: 'review', desktop: false, projects: [manualRepo], trustedReceipts: trusted, requireTrustedReceipts: true,
    })
    expect(res.ok).toBe(true)
    expect(res.manualOnly).toBe(true)
    const done = advance(run, env, { kind: 'pass', text: '纯人工验收通过', trustedReceipts: trusted })
    expect(done.cursor).toBe(run.plan.steps.length)
  })
})
