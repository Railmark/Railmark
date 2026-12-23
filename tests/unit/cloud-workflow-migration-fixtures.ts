import type { TeamActor } from '@/lib/cloud/types'
import type { Delivery } from '@/lib/mygo'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'
import { resolvePlan, type Context } from '@/lib/orchestration/plan'
import { start } from '@/lib/orchestration/run'
import type { Handoff } from '@/lib/planning/types'

export const owner: TeamActor = { id: 1, teamId: 10, kind: 'human', displayName: '产品', enabled: true, role: 'owner', userId: 'u1' }
export const coderA: TeamActor = { id: 2, teamId: 10, kind: 'bot', displayName: 'CoderA', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
export const coderB: TeamActor = { id: 4, teamId: 10, kind: 'bot', displayName: 'CoderB', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'coder' } }
export const tester: TeamActor = { id: 3, teamId: 10, kind: 'bot', displayName: 'Tester', enabled: true, botEngine: 'codex', botConfig: { slotKey: 'tester' } }

export const snapshot = JSON.stringify({ title: '历史迁移', scope: '国内', implementation: '', acceptance: 'AC1 兼容通过', children: [] })
export const signed: Handoff = {
  requirementId: 88, revision: 1, actorId: 1, actorName: '产品', productActorId: 1, engineerId: 1,
  action: 'confirm', status: 'confirmed', snapshot, questions: [], summary: '确认', createdAt: '', reason: '', local: false,
}

export function makeDelivery(
  projectId: number,
  directoryId: number,
  projectName: string,
  group = 'backend',
  bindingState?: Delivery['bindingState'],
  branch = 'feat/legacy',
): Delivery {
  return {
    projectId, directoryId, projectName, path: '/local/' + directoryId,
    group, state: 'todo', branch, baseBranch: 'main', pushTarget: '', conflicts: [], bindingState,
  }
}

export function memStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
  }
}

// Build an authentic HEAD 631b69a checkpoint: no schemaVersion, no plan.cloud,
// no projectId on Target, legacy deliveryId = JSON.stringify([directoryId, group]).
export function build631b69aArchive(options: { sensitive?: boolean, multiSameGroup?: boolean } = {}): Checkpoint {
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
