import type { Delivery } from '../mygo'
import type { RunResult, Verification, WorkflowTarget } from '../mygo-automation'
import type { Run } from './run'

export type Target = Pick<Delivery, 'directoryId' | 'projectName' | 'branch' | 'group'>
export interface Product {
  target: Target
  result: RunResult
  check?: Verification
}

export function targetOf({ directoryId, projectName, branch, group }: Target): Target {
  return { directoryId, projectName, branch, group }
}

export const deliveryId = (d: Target) => JSON.stringify([d.directoryId, d.group])

export function products(run: Run, repair = false) {
  const current = new Map<string, Product>()
  for (const entry of run.log) {
    if (entry.kind === 'freeze') current.clear()
    if (entry.kind === 'reject' && !repair) {
      for (const [id, p] of current) current.set(id, { target: p.target, result: p.result })
    }
    if (entry.product) current.set(deliveryId(entry.product.target), entry.product)
    if (entry.check) {
      for (const [id, p] of current) {
        if (p.result.artifact === entry.check.artifact && p.result.digest === entry.check.digest)
          current.set(id, { ...p, check: entry.check })
      }
    }
  }
  return current
}

// Retain old copies for repair, never their test receipts. A failed repository
// must change, while unaffected siblings can be submitted again after retesting.
export function requireRepair(run: Run, text: string, evidence?: Record<string, string>) {
  const index = run.log.findLastIndex(e => e.kind === 'reject' || e.kind === 'freeze')
  if (index < 0 || run.log[index].kind !== 'reject') return
  const log = run.log.slice(0, index)
  const previous = log.findLast(e => e.kind === 'freeze' || (e.kind === 'pass' && e.step.slot === 'coder'))
  if (!previous || previous.kind === 'freeze') return
  const before = products({ ...run, log })
  const after = products(run)
  // External deliveries have no local digest. Require a new, explicit receipt.
  const external = run.plan.targets?.some(t => {
    const id = deliveryId(t)
    const reference = evidence?.[id]?.trim()
    return !after.has(id) && reference && reference !== previous.evidence?.[id]?.trim()
  })
  let changed = !!external || after.size > before.size ||
    (!before.size && !(run.plan.targets?.length > 1) && text !== previous.text)
  for (const [id, p] of before) {
    if (after.get(id)?.result.digest !== p.result.digest) changed = true
    else if (p.check?.status === 'failed') throw Error(p.target.projectName + ' 验证失败，需提交修复后的变更')
  }
  if (!changed) throw Error('退回后需提交修复后的变更或更新人工交付凭据')
}

export function order(run: Run, spaceKey: string, d: Target, artifact = ''): WorkflowTarget {
  if (!spaceKey || !run.revision || !d.branch) throw Error('请核对本地工作区、已确认需求与交付分支')
  return {
    spaceKey, requirementId: run.plan.requirementId, directoryId: d.directoryId,
    branch: d.branch, group: d.group, revision: run.revision, snapshot: run.snapshot,
    artifact, model: '', provider: '', context: '',
  }
}

export function checkMatches(product: Product, check: Verification) {
  const r = product.result
  if (check.artifact !== r.artifact || check.digest !== r.digest || check.base !== r.baseCommit ||
    !['failed', 'manual', 'passed'].includes(check.status)) throw Error('验真结果与当前交付不一致')
}

export function requireChecks(run: Run) {
  for (const p of products(run).values()) {
    if (!p.check) throw Error(p.target.projectName + ' 尚未核验副本')
    checkMatches(p, p.check)
    if (p.check.status === 'failed') throw Error(p.target.projectName + ' 验证失败，请退回修改')
  }
}

export async function recheck(run: Run, key: string, verify: (req: WorkflowTarget, test: boolean) => Promise<Verification>) {
  for (const p of products(run).values()) {
    const result = await verify(order(run, key, p.target, p.result.artifact), false)
    checkMatches(p, result)
    if (result.status === 'failed') throw Error(result.report)
  }
}

// One coder node can fork across repositories, with a separate executor
// per target. The shared contract and upstream dependencies stay identical.
export function assignedRun(run: Run, d: Target): Run {
  const step = run.plan.steps[run.cursor]
  const actorId = step.targetActors?.[deliveryId(d)]
  if (!actorId) return run
  const steps = run.plan.steps.slice()
  steps[run.cursor] = { ...step, actorId }
  return { ...run, plan: { ...run.plan, steps } }
}
