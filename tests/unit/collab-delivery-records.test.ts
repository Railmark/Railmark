import { expect, it } from 'vitest'
import { repairScope, taskStatus } from '@/lib/collab/delivery-tasks'
import { approvedCopies, measuredCases, reviewTarget, type DeliveryRecord, type DeliveryTask } from '@/lib/collab/delivery-records'
import { verificationDetails } from '@/lib/collab/verification-details'
import type { CollabSession } from '@/lib/collab/types'
import type { Verification, WorkflowTarget } from '@/lib/mygo-automation'
import { sha256Hex } from '@/lib/orchestration/hash'
import { codeRecords } from '@/lib/collab/code-records'

const tasks: DeliveryTask[] = [
  { id: 'T1', text: '接口', tags: ['AC1'], targets: [1, 2], dependsOn: [] },
  { id: 'T2', text: '页面', tags: ['AC2'], targets: [3], dependsOn: ['T1'] },
]
const check = { artifact: 'copy', base: 'a'.repeat(40), digest: 'b'.repeat(64), diffDigest: sha256Hex('changes'),
  revision: 3, owner: 1, target: 1, status: 'passed', runs: [{ command: 'node --test', exitCode: 0, status: 'passed', passed: ['AC1'] }] }
function session(tests: DeliveryRecord) {
  return {
    stageIndex: 2, workflowSnapshot: { version: 'v1' },
    stages: [{ slot: 'architect', actorId: 1 }, { slot: 'coder', actorId: 2 }, { slot: 'tester', actorId: 3 }],
    messages: [{ stageIndex: 0, type: 'summary', actorId: 1, delivery: { tasks, checks: [] } },
      { stageIndex: 1, type: 'summary', actorId: 2, delivery: { checks: [check, { ...check, target: 2 }, { ...check, target: 3 }] } },
      { stageIndex: 2, type: 'summary', actorId: 3, delivery: tests }],
  } as unknown as CollabSession
}

it('多仓与依赖必须全部实测，单仓通过不能完成跨仓任务', () => {
  const page = { ...check, target: 3, runs: [{ ...check.runs[0], passed: ['AC2'] }] }
  const partial = session({ checks: [check, page] })
  expect(taskStatus(partial, tasks[0])).toBe('待验证')
  expect(taskStatus(partial, tasks[1])).toBe('等待前置任务')
  const complete = session({ checks: [check, { ...check, target: 2 }, page] })
  expect(taskStatus(complete, tasks[0])).toBe('已实测')
  expect(taskStatus(complete, tasks[1])).toBe('已实测')
})

it('返修按失败用例和下游依赖确定范围', () => {
  const failure = { checks: [{ ...check, status: 'failed', runs: [{ command: 'node --test', status: 'failed', exitCode: 1,
    failed: ['AC1'] }] }] }
  expect(repairScope(session(failure), failure)).toEqual({ targets: [1, 2, 3], tags: ['AC1', 'AC2'], tasks: ['T1', 'T2'] })
})

it('验收报告须覆盖任务关联的全部仓库，失败记录优先', () => {
  const record = { tasks, checks: [check] }
  expect(measuredCases(record, ['AC1']).size).toBe(0)
  record.checks.push({ ...check, target: 2 })
  expect(measuredCases(record, ['AC1']).size).toBe(1)
  record.checks.push({ ...check, target: 3, status: 'failed' })
  expect(measuredCases(record, ['AC1']).size).toBe(0)
})

it('单一验收编号不会伪装成多个场景的独立实测', () => {
  const probe = { tag: 'AC1', scenario: '首屏', input: '订单', expected: '列表', actual: '显示列表' }
  const render = (probes: unknown[]) => codeRecords({ probes }, ['AC1'], new Set(['AC1']), 'tester', [], 1, [], { checks: [check] })
  expect(render([probe])).toContain('通过 · #1.1')
  const repeated = render([probe, { ...probe, scenario: '下一屏' }])
  expect(repeated).not.toContain('通过 · #1.1')
  expect(repeated).toContain('未实测')
})

it('仅认可当前版本、零退出值的真实用例，拒绝伪造命令及额外字段', () => {
  const record = { checks: [check] }
  expect(measuredCases(record, ['AC1V2']).size).toBe(0)
  expect(measuredCases(record, ['AC1']).size).toBe(1)
  const v = { ...check, report: '', diff: '' }
  expect(() => verificationDetails({ ...v, runs: [{ ...check.runs[0], exitCode: 2 }] })).toThrow()
  expect(() => verificationDetails({ ...v, runs: [{ ...check.runs[0], command: 'other command' }] })).toThrow()
  const extra = { ...check.runs[0], raw: 'private' }
  expect(verificationDetails({ ...v, runs: [extra] }).runs?.[0]).not.toHaveProperty('raw')
})

it('评审只核对研发提交的同一副本及完整差异', () => {
  const s = session({ checks: [check] })
  const record = s.messages[1].delivery!
  approvedCopies(s, record)
  expect(() => approvedCopies(s, { checks: [{ ...check, artifact: 'changed' }] })).toThrow()
  const ctx = { record, reviewTargets: [], patches: [] }
  const target = { mode: 'local' } as WorkflowTarget
  const v: Verification = { ...check, report: '', diff: 'changes' }
  reviewTarget(ctx, target, v)
  expect(ctx.patches).toEqual(['changes'])
  expect(() => reviewTarget(ctx, target, { ...v, diff: '部分隐藏' })).toThrow()
})
