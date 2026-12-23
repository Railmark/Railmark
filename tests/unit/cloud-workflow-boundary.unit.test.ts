import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamActor } from '@/lib/cloud/types'
import {
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  CloudSnapshotUnsafeError,
  createCloudWorkflowBackend,
  deserializeCloudWorkflowRecord,
  serializeCloudWorkflowRecord,
} from '@/lib/cloud/workflow-record-repository'
import type { Delivery } from '@/lib/mygo'
import { emptyPending, type Checkpoint } from '@/lib/orchestration/checkpoint'
import { targetOf } from '@/lib/orchestration/delivery'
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
const coderBot: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'Coder', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
const testerBot: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

const cleanSnapshot = JSON.stringify({
  title: '退款单按业务相对路径校验',
  scope: '支持 src/billing/refund.ts 与订单号退款',
  implementation: '仅改动 src/billing/refund.ts',
  acceptance: 'AC1 退款成功返回流水号\nAC2 重复退款被幂等拦截',
  children: [],
})

const signed: Handoff = {
  requirementId: 99, revision: 2, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot: cleanSnapshot, questions: [], summary: '确认需求', createdAt: '', reason: '', local: false,
}

function makeDelivery(projectId: number, directoryId: number, group = 'backend', bindingState?: Delivery['bindingState']): Delivery {
  return {
    projectId, directoryId, projectName: 'billing-api', path: '/Users/alice/dev/billing-api',
    group, state: 'todo', branch: 'feat/refund', baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

function buildDirtyRun(dev: Delivery) {
  const ctx: Context = {
    teamId: 10, cloud: true, actors: [owner, coderBot, testerBot], squads: [], workflows: [],
    requirement: { id: 99, squadId: 0, workflowId: 0, projects: [dev] },
  }
  const env: Environment = {
    snapshot: cleanSnapshot, actors: ctx.actors, history: [signed], cloud: true, localExecution: true, userId: 'u1', projects: [dev],
  }
  let run = advance(start(resolvePlan(ctx, { workflow: 'signed' }), cleanSnapshot), env, { kind: 'freeze' })
  run = advance(run, env, { kind: 'pass', text: '架构拆解：修改 src/billing/refund.ts 支持幂等退款' })

  const macPath = '/Users/alice/private/billing/src/refund.ts'
  const linuxPath = '/home/runner/work/billing/main.go'
  const winPath = 'C:\\Users\\bob\\repo\\secret.env'
  const uncPath = '\\\\fileserver\\corp\\keys\\prod.pem'
  const fileUri = 'file:///Users/alice/workspace/app.ts'
  const rawSecret = 'sk-proj-99887766554433221100aabbcc'
  const rawJwt = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.sig123456'
  const rawDiff = 'diff --git a/src/refund.ts b/src/refund.ts\n@@ -1,2 +1,3 @@\n+export const SECRET_BILLING_CODE = 1'
  const rawStack = 'Error: boom\n    at refundOrder (/Users/alice/private/billing/src/refund.ts:42:13)\n    at main (C:\\Users\\bob\\repo\\index.ts:8:5)'

  const result = {
    artifact: '20261222-101010', digest: 'a'.repeat(64), directory: macPath,
    branch: 'feat/refund', baseCommit: 'b'.repeat(40),
    summary: `Edited ${macPath} and ${linuxPath} and ${winPath} and ${uncPath} and ${fileUri}`,
    changes: [
      { path: 'src/billing/refund.ts', status: 'M' },
      { path: '/Users/alice/private/escape.ts', status: 'M' },
      { path: 'C:\\Users\\bob\\escape.ts', status: 'A' },
      { path: '../outside.ts', status: 'M' },
    ],
    moreChanges: false,
  }
  run = advance(run, env, {
    kind: 'edit',
    product: { target: targetOf(dev, true), result },
    text: `CLI output:\n${macPath}\n${winPath}\n${uncPath}\n${rawSecret}\n${rawDiff}`,
  })
  run = advance(run, env, { kind: 'pass', text: '研发完成 src/billing/refund.ts，请核验 AC1 与 AC2' })

  const tapReport = [
    '隔离 node --test',
    'ok 1 - AC1 退款成功返回流水号',
    `not ok 2 - AC2 failed at ${macPath} token=${rawSecret}`,
    rawStack,
    rawDiff,
    'export function hiddenSource() { return 42 }',
    '# pass 1',
    '# fail 1',
  ].join('\n')
  const check = {
    artifact: result.artifact, digest: result.digest, base: result.baseCommit,
    status: 'failed', report: tapReport, diff: rawDiff,
  }
  run = advance(run, env, { kind: 'verify', check, text: `verify dump: ${rawStack}\n${rawJwt}` })
  run = advance(run, env, {
    kind: 'draft',
    text: `Bot draft leaked ${rawSecret}\n${rawDiff}`,
    findings: [
      { id: 'AC1', verdict: 'supported', reason: `ok in ${linuxPath}` },
      { id: 'AC2', verdict: 'unverified', reason: `saw ${rawJwt} at ${uncPath}` },
    ],
  })
  return { run, env, leaks: [macPath, linuxPath, winPath, uncPath, fileUri, rawSecret, rawJwt, 'SECRET_BILLING_CODE', 'hiddenSource', 'refundOrder'] }
}

describe('Phase 1-B-F1 任务 A：云端持久化 DTO 白名单、全字段脱敏与真实 RPC 边界', () => {
  beforeEach(() => { rpcMock.mockReset() })

  it('拦截 macOS/Linux/Windows/UNC/file URI 路径、源码、补丁、堆栈、凭据及所有副本字段与未知字段，且实际 RPC body 干净', async () => {
    const dev = makeDelivery(42, 7, 'backend', 'manual')
    const { run, leaks } = buildDirtyRun(dev)

    const dirtyWithUnknown = {
      policy: {
        workflow: 'signed',
        unknownPolicyFlag: 'LEAK_UNKNOWN_POLICY',
        targetActors: { '["project",42,"backend"]': 2, '[7,"backend"]': 3 },
      },
      job: {
        id: 'job-1', label: '测试执行', status: 'interrupted', at: '2026-12-22T00:00:00Z',
        reason: `Crash at C:\\Users\\bob\\repo\\secret.env with ${leaks[5]}`,
        workerPid: 99999,
      },
      run: {
        ...run,
        repoIdentity: 'LEAK_REPO_IDENTITY',
        plan: { ...run.plan, extraPlanSecret: 'LEAK_EXTRA_PLAN' },
        log: run.log.map(entry => ({
          ...entry,
          rawCliStdout: 'LEAK_RAW_CLI_STDOUT',
          ...(entry.output ? {
            output: {
              ...entry.output,
              items: entry.output.items.map(item => ({
                ...item,
                text: entry.kind === 'draft' ? `output leak ${leaks[5]} ${leaks[0]}` : item.text,
              })),
            },
          } : {}),
        })),
      },
      previous: [{ ...run, prevDebugDump: 'LEAK_PREV_DUMP' }],
      pending: {
        text: `copied CLI output:\n${leaks[0]}\n${leaks[2]}\n${leaks[3]}\n${leaks[5]}\ndiff --git a/x b/x\n+leak`,
        evidence: { AC1: '实测订单号 20261222 退款成功，见 src/billing/refund.ts' },
        resolutions: { AC2: '已补测幂等拦截，确认通过' },
        draftTempPath: 'LEAK_DRAFT_TEMP',
      },
      unknownTopLevel: 'LEAK_TOP_LEVEL',
    } as unknown as Checkpoint

    const capturedBodies: string[] = []
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: 0, body: '' }, error: null }
      if (fn === 'workflow_draft_save') {
        capturedBodies.push(String(params.p_body))
        return { data: { locked: false, revision: 1, body: '' }, error: null }
      }
      throw Error('unexpected rpc ' + fn)
    })

    const storage = { getItem: () => null, setItem() {}, removeItem() {} }
    const backend = createCloudWorkflowBackend(10, 'req:99', undefined, { targets: [dev] })
    const journal = await openJournal(storage, 'cloud:req:99', backend)
    await journal.save(journal.current(), dirtyWithUnknown)

    expect(capturedBodies).toHaveLength(1)
    const rpcBody = capturedBodies[0]
    for (const token of [
      ...leaks,
      'LEAK_UNKNOWN_POLICY', 'LEAK_REPO_IDENTITY', 'LEAK_EXTRA_PLAN',
      'LEAK_RAW_CLI_STDOUT', 'LEAK_PREV_DUMP', 'LEAK_DRAFT_TEMP', 'LEAK_TOP_LEVEL',
      'workerPid', 'escape.ts', '../outside.ts', '[7,"backend"]',
    ]) {
      expect(rpcBody).not.toContain(token)
    }

    const dto = JSON.parse(rpcBody)
    expect(dto.schemaVersion).toBe(CLOUD_WORKFLOW_SCHEMA_VERSION)
    expect(Object.keys(dto).sort()).toEqual(['job', 'pending', 'policy', 'previous', 'run', 'schemaVersion'])
    // Safe relative path and human business inputs survive untouched.
    expect(dto.run.log.find((e: { product?: unknown }) => e.product).product.result.changes)
      .toEqual([{ path: 'src/billing/refund.ts', status: 'M' }])
    expect(dto.run.log.find((e: { kind: string }) => e.kind === 'pass').text)
      .toContain('src/billing/refund.ts')
    expect(dto.pending.evidence.AC1).toBe('实测订单号 20261222 退款成功，见 src/billing/refund.ts')
    // Structured TAP verification preserves safe AC1 case and flags redaction.
    const verifyEntry = dto.run.log.find((e: { check?: unknown }) => e.check)
    expect(verifyEntry.check.diff).toBe('')
    expect(verifyEntry.check.report).toContain('ok 1 - AC1')
    expect(verifyEntry.check.report).not.toContain('failed at')
    expect(verifyEntry.check.structured).toMatchObject({ status: 'failed', passedCount: 1, failedCount: 1, redacted: true })
  })

  it('非 TAP 原始测试日志采取保守结构化摘要策略，绝不原样或换字段上传', () => {
    const dev = makeDelivery(42, 7, 'backend', 'manual')
    const { run } = buildDirtyRun(dev)
    const rawCliRun = {
      ...run,
      log: run.log.map(e => e.check ? {
        ...e,
        check: {
          ...e.check,
          status: 'failed',
          report: '$ go test ./...\nFAIL github.com/acme/pay\npanic: nil pointer\ngoroutine 1 [running]:\n\t/home/ci/pay.go:88',
        },
      } : e),
    }
    const serialized = serializeCloudWorkflowRecord({ policy: { workflow: 'signed' }, run: rawCliRun }, false)
    expect(serialized).not.toContain('go test')
    expect(serialized).not.toContain('panic:')
    expect(serialized).not.toContain('/home/ci/pay.go')
    const parsed = JSON.parse(serialized)
    const check = parsed.run.log.find((e: { check?: unknown }) => e.check).check
    expect(check.structured).toMatchObject({ status: 'failed', redacted: true })
    expect(check.report).toContain('独立验证结果：失败')
  })

  it('签署快照拒绝静默改写：含凭据或本机路径直接阻断上云，篡改 snapshotHash 拒绝反序列化', () => {
    const dev = makeDelivery(42, 7, 'backend', 'manual')
    const { run } = buildDirtyRun(dev)
    const unsafeSnapshot = JSON.stringify({
      title: '带密钥的签署',
      scope: '国内',
      implementation: 'api_key=super_secret_12345',
      acceptance: 'AC1 ok',
      children: [],
    })
    expect(() => serializeCloudWorkflowRecord({ policy: {}, run: { ...run, snapshot: unsafeSnapshot } }, false))
      .toThrow(CloudSnapshotUnsafeError)

    const validJson = serializeCloudWorkflowRecord({ policy: { workflow: 'signed' }, run }, false)
    const parsed = JSON.parse(validJson)
    expect(parsed.run.snapshot).toBe(cleanSnapshot)
    const tampered = JSON.stringify({ ...parsed, run: { ...parsed.run, snapshotHash: '0'.repeat(64) } })
    expect(() => deserializeCloudWorkflowRecord(tampered, false)).toThrow('快照')
  })

  it('跨设备恢复运行实例与回执，但不可只用本地日志批准最终验收', async () => {
    const devA = makeDelivery(42, 7, 'backend', 'manual')
    const webTarget = makeDelivery(42, 0, 'backend')
    const ctx: Context = {
      teamId: 10, cloud: true, actors: [owner, coderBot, testerBot], squads: [], workflows: [],
      requirement: { id: 99, squadId: 0, workflowId: 0, projects: [devA] },
    }
    const envA: Environment = {
      snapshot: cleanSnapshot, actors: ctx.actors, history: [signed], cloud: true, localExecution: true, userId: 'u1', projects: [devA],
    }
    let run = advance(start(resolvePlan(ctx, { workflow: 'signed' }), cleanSnapshot), envA, { kind: 'freeze' })
    run = advance(run, envA, { kind: 'pass', text: '架构拆解完成' })
    const result = {
      artifact: '20261222-101011', digest: 'c'.repeat(64), directory: '', branch: 'feat/refund',
      baseCommit: 'd'.repeat(40), summary: '完成退款幂等逻辑', changes: [{ path: 'src/billing/refund.ts', status: 'M' }], moreChanges: false,
    }
    run = advance(run, envA, { kind: 'edit', product: { target: targetOf(devA, true), result }, text: '提交退款逻辑' })
    run = advance(run, envA, { kind: 'pass', text: '研发提交完成' })
    run = advance(run, envA, {
      kind: 'verify',
      check: { artifact: '20261222-101011', digest: 'c'.repeat(64), base: 'd'.repeat(40), status: 'passed', report: 'AC1 passed', diff: '' },
      text: '验证通过',
    })
    run = advance(run, envA, { kind: 'pass', text: '测试通过', evidence: { AC1: '流水号正确', AC2: '幂等拦截' } })

    let stored = ''
    let rev = 0
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') return { data: { locked: false, revision: rev, body: stored }, error: null }
      if (fn === 'workflow_draft_save') {
        stored = String(params.p_body)
        rev += 1
        return { data: { locked: false, revision: rev, body: '' }, error: null }
      }
      throw Error('unexpected rpc ' + fn)
    })

    const storage = { getItem: () => null, setItem() {}, removeItem() {} }
    const jA = await openJournal(storage, 'cloud:req:99', createCloudWorkflowBackend(10, 'req:99', undefined, { targets: [devA] }))
    await jA.save(jA.current(), { ...jA.current(), policy: { workflow: 'signed' }, run })

    // Reopen on Web (directoryId = 0) and finish final human review.
    const jWeb = await openJournal(storage, 'cloud:req:99', createCloudWorkflowBackend(10, 'req:99', undefined, { targets: [webTarget] }))
    const restored = jWeb.current().run!
    expect(restored.runId).toBe(run.runId)
    expect(() => advance(restored, { ...envA, localExecution: false, projects: [webTarget] }, { kind: 'pass', text: 'Web 验收通过' })).toThrow('服务端')
    const before = JSON.parse(stored).run
    await jWeb.save(jWeb.current(), { ...jWeb.current(), pending: { ...emptyPending, text: '补充人工说明' } })
    expect(JSON.parse(stored).run).toEqual(before)
    expect(rev).toBe(2)
  })
})
