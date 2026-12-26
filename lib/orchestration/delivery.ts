import type { Delivery } from '../mygo'
import type { RunResult, Verification, WorkflowTarget } from '../mygo-automation'
import { sha256Hex } from './hash'
import type { Run } from './run'
import { runBinding } from './execution-lease'
import type { JobControl } from './queue'

export type Target = Pick<Delivery, 'directoryId' | 'projectName' | 'branch' | 'group'> & { projectId?: number }
export interface Product {
  target: Target
  result: RunResult
  check?: Verification
}

export interface CloudExecutionContext {
  gitScope: string
  cloudTeamId: number
  control?: JobControl
}

export type ArtifactProbeState = 'missing' | 'present' | 'invalid' | 'unavailable'
export interface ArtifactProbe {
  artifact: string
  state: ArtifactProbeState
  reason?: string
}
export type ArtifactProbeMap = ReadonlyMap<string, ArtifactProbe>

export function toArtifactProbeMap(list: readonly ArtifactProbe[]): ArtifactProbeMap {
  const map = new Map<string, ArtifactProbe>()
  for (const item of list) map.set(item.artifact, item)
  return map
}

export function isLocalBoundDelivery(d: Pick<Delivery, 'directoryId' | 'bindingState'>, cloud: boolean): boolean {
  return cloud ? d.directoryId > 0 && (d.bindingState === 'auto' || d.bindingState === 'manual') : d.directoryId > 0
}

export function isCloudRun(run: Pick<Run, 'plan'>): boolean {
  return Boolean(run.plan.cloud || run.plan.targets?.some(t => (t.projectId ?? 0) > 0 && t.directoryId === 0))
}

export function targetOf({ projectId, directoryId, projectName, branch, group }: Target, cloud = false): Target {
  const hasProject = typeof projectId === 'number' && projectId > 0
  return {
    ...(hasProject ? { projectId } : {}),
    directoryId: cloud ? 0 : directoryId,
    projectName,
    branch,
    group,
  }
}

export function targetKey(d: Target, cloud = false) {
  return cloud
    ? JSON.stringify([d.projectId ?? 0, d.projectName, d.branch, d.group])
    : JSON.stringify([d.directoryId, d.projectName, d.branch, d.group])
}

export function deliveryId(d: Target, cloud = false) {
  if (cloud && d.projectId && d.projectId > 0) return JSON.stringify(['project', d.projectId, d.group])
  return JSON.stringify([d.directoryId, d.group])
}

export function products(run: Run, repair = false) {
  const cloud = isCloudRun(run)
  const current = new Map<string, Product>()
  const editIndex = new Map<string, number>()
  for (let i = 0; i < run.log.length; i++) {
    const entry = run.log[i]
    if (entry.kind === 'freeze') {
      current.clear()
      editIndex.clear()
    }
    if (entry.kind === 'reject' && !repair) {
      for (const [id, p] of current) current.set(id, { target: p.target, result: p.result })
    }
    if (entry.kind === 'edit' && entry.step.slot === 'coder' && entry.product) {
      const id = deliveryId(entry.product.target, cloud)
      current.set(id, { target: entry.product.target, result: entry.product.result })
      editIndex.set(id, i)
    }
    if (entry.kind === 'verify' && entry.step.slot === 'tester' && entry.check) {
      for (const [id, p] of current) {
        if (i <= (editIndex.get(id) ?? -1)) continue
        if (p.result.artifact === entry.check.artifact && p.result.digest === entry.check.digest)
          current.set(id, { ...p, check: entry.check })
      }
    }
  }
  return current
}

// Retain old copies for repair, never their test receipts. A failed repository
// must change digest, even if regenerated with a new artifact ID.
export function requireRepair(run: Run, text: string, evidence?: Record<string, string>, collabRetestHash?: string) {
  const index = run.log.findLastIndex(e => e.kind === 'reject' || e.kind === 'freeze')
  if (index < 0 || run.log[index].kind !== 'reject') return
  const log = run.log.slice(0, index)
  const previous = log.findLast(e => e.kind === 'freeze' || (e.kind === 'pass' && e.step.slot === 'coder'))
  if (!previous || previous.kind === 'freeze') return
  const cloud = isCloudRun(run)
  const before = products({ ...run, log })
  const after = products(run)
  const failedArtifacts = new Set<string>()
  for (const e of log) {
    if (e.kind === 'freeze') failedArtifacts.clear()
    if (e.kind === 'verify' && e.step.slot === 'tester' && e.check?.status === 'failed')
      failedArtifacts.add(e.check.artifact)
  }
  const external = run.plan.targets?.some(t => {
    const id = deliveryId(t, cloud)
    const reference = evidence?.[id]?.trim()
    return !after.has(id) && reference && reference !== previous.evidence?.[id]?.trim()
  })
  let changed = !!external || after.size > before.size ||
    (!before.size && !(run.plan.targets?.length > 1) && text !== previous.text)
  for (const [id, p] of before) {
    const nextDigest = after.get(id)?.result.digest
    if (nextDigest !== p.result.digest) changed = true
    else if (p.check?.status === 'failed' || failedArtifacts.has(p.result.artifact))
      throw Error(p.target.projectName + ' 验证失败，需提交修复后的变更')
  }
  if (!changed && cloud && collabRetestHash && /^[0-9a-f]{64}$/.test(collabRetestHash) &&
      before.size && before.size === run.plan.targets?.length && after.size === before.size) {
    const hashFor = (entries: Run['log'], id: string) => entries.findLast(e =>
      e.kind === 'edit' && e.product && deliveryId(e.product.target, true) === id)?.collabInputHash
    const revalidated = [...before].every(([id, p]) => {
      const oldHash = hashFor(log, id)
      // A manual check is still pending. Only an explicit re-test with a fresh
      // edit for every target may keep its digest, and it must run verification again.
      return (p.check?.status === 'passed' || p.check?.status === 'manual') && !!oldHash && oldHash !== collabRetestHash &&
        hashFor(run.log.slice(index + 1), id) === collabRetestHash
    })
    if (revalidated) return
  }
  if (!changed) throw Error('退回后需提交修复后的变更或更新人工交付凭据')
}

export function order(run: Run, spaceKey: string, d: Target, artifact = ''): WorkflowTarget {
  if (!spaceKey || !run.revision || !d.branch) throw Error('请核对本地工作区、已确认需求与交付分支')
  return {
    mode: 'local', spaceKey, requirementId: run.plan.requirementId, directoryId: d.directoryId,
    branch: d.branch, group: d.group, revision: run.revision, snapshot: run.snapshot,
    artifact, model: '', provider: '', context: '',
  }
}

export function cloudOrder(run: Run, cloudCtx: CloudExecutionContext, d: Delivery, artifact = ''): WorkflowTarget {
  if (!cloudCtx.gitScope || cloudCtx.cloudTeamId <= 0 || !run.revision || !d.projectId || !d.directoryId || !d.branch || !d.group) {
    throw Error('请核对云端仓库绑定、已确认需求与交付分支')
  }
  const control = cloudCtx.control
  return {
    mode: 'cloud',
    spaceKey: '',
    gitScope: cloudCtx.gitScope,
    cloudTeamId: cloudCtx.cloudTeamId,
    ...(control ? { jobId: control.jobId, ...runBinding(run), ...control.credentials?.(cloudCtx.cloudTeamId, 'req:' + run.plan.requirementId) } : {}),
    projectId: d.projectId,
    projectName: d.projectName,
    requirementId: run.plan.requirementId,
    directoryId: d.directoryId,
    branch: d.branch,
    group: d.group,
    revision: run.revision,
    snapshot: run.snapshot,
    snapshotHash: sha256Hex(run.snapshot),
    artifact,
    model: '',
    provider: '',
    context: '',
  }
}

export type EditIntent = 'fresh' | 'reuse' | 'regenerate'

export function resolveEditArtifact(
  intent: EditIntent,
  prior: Product | undefined,
  probe: ArtifactProbe | undefined,
  confirmedRegenerate = false,
): string {
  if (intent === 'fresh') return ''
  if (intent === 'reuse') {
    if (!prior) throw Error('缺少可沿用的原副本记录')
    if (probe && probe.state !== 'present') {
      throw Error(probe.reason ? `原副本无法在本机沿用：${probe.reason}` : '原副本不在本机或已失效，请确认重新生成独立副本')
    }
    return prior.result.artifact
  }
  if (!confirmedRegenerate) throw Error('重新生成独立副本前必须由用户明确确认')
  return ''
}

const CLOUD_ARTIFACT_RE = /^[0-9]{8}-[0-9]+$/
const CLOUD_SHA256_RE = /^[0-9a-f]{64}$/
const CLOUD_OID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export function checkMatches(product: Product, check: Verification, cloud = false) {
  const r = product.result
  if (!r.artifact?.trim() || !r.digest?.trim() || !r.baseCommit?.trim() ||
    !check.artifact?.trim() || !check.digest?.trim() || !check.base?.trim()) {
    throw Error('交付或验证回执缺少 artifact、digest 或 baseCommit')
  }
  if (cloud && (!CLOUD_ARTIFACT_RE.test(r.artifact) || !CLOUD_SHA256_RE.test(r.digest) || !CLOUD_OID_RE.test(r.baseCommit) ||
    !CLOUD_ARTIFACT_RE.test(check.artifact) || !CLOUD_SHA256_RE.test(check.digest) || !CLOUD_OID_RE.test(check.base))) {
    throw Error('云端交付或验证回执标识、摘要或基准提交格式无效')
  }
  if (check.artifact !== r.artifact || check.digest !== r.digest || check.base !== r.baseCommit ||
    !['failed', 'manual', 'passed'].includes(check.status)) throw Error('验真结果与当前交付不一致')
}

export function requireChecks(run: Run, cloud = isCloudRun(run)) {
  const failed = new Set<string>()
  for (const e of run.log) {
    if (e.kind === 'freeze') failed.clear()
    if (e.kind === 'verify' && e.step.slot === 'tester' && e.check?.status === 'failed') failed.add(e.check.artifact)
  }
  for (const p of products(run).values()) {
    if (!p.check) throw Error(p.target.projectName + ' 尚未核验副本')
    checkMatches(p, p.check, cloud)
    if (p.check.status === 'failed') throw Error(p.target.projectName + ' 验证失败，请退回修改')
    if (p.check.status === 'manual' && failed.has(p.result.artifact))
      throw Error(p.target.projectName + ' 已有失败验证记录，不能被 manual 覆盖')
  }
}

export async function recheck(run: Run, key: string, verify: (req: WorkflowTarget, test: boolean) => Promise<Verification>) {
  requireChecks(run, false)
  for (const p of products(run).values()) {
    const result = await verify(order(run, key, p.target, p.result.artifact), false)
    checkMatches(p, result, false)
    if (result.status === 'failed') throw Error(result.report)
  }
}

export async function recheckCloud(
  run: Run,
  cloudCtx: CloudExecutionContext | undefined,
  projects: Delivery[],
  localProbes: ArtifactProbeMap | undefined,
  verify: (req: WorkflowTarget, test: boolean) => Promise<Verification>,
  desktop = Boolean(cloudCtx),
) {
  requireChecks(run, true)
  const list = [...products(run).values()]
  if (!list.length || !desktop) return
  if (!localProbes) throw Error('本机副本探测失败，无法确认是否存在本机副本')
  for (const p of list) {
    const probe = localProbes.get(p.result.artifact)
    if (!probe || probe.state === 'unavailable') {
      throw Error(`${p.target.projectName} 本机副本探测异常${probe?.reason ? '：' + probe.reason : ''}，已阻断验收`)
    }
    if (probe.state === 'invalid') {
      throw Error(`${p.target.projectName} 本机副本无效或凭据丢失${probe.reason ? '：' + probe.reason : ''}，已阻断验收`)
    }
    if (probe.state === 'missing') continue
    const live = projects.find(d => deliveryId(d, true) === deliveryId(p.target, true))
    if (!live || !isLocalBoundDelivery(live, true)) {
      throw Error(`${p.target.projectName} 本机存在副本，但仓库绑定已清除或失效，请重新绑定后复验`)
    }
    if (!cloudCtx) {
      throw Error(`${p.target.projectName} 本机存在副本，但缺少云端执行上下文，无法复验`)
    }
    const result = await verify(cloudOrder(run, cloudCtx, live, p.result.artifact), false)
    checkMatches(p, result, true)
    if (result.status === 'failed') throw Error(result.report || `${p.target.projectName} 本机复验失败`)
  }
}

// One coder node can fork across repositories, with a separate executor
// per target. The shared contract and upstream dependencies stay identical.
export function assignedRun(run: Run, d: Target): Run {
  const step = run.plan.steps[run.cursor]
  const actorId = step.targetActors?.[deliveryId(d, isCloudRun(run))]
  if (!actorId) return run
  const steps = run.plan.steps.slice()
  steps[run.cursor] = { ...step, actorId }
  return { ...run, plan: { ...run.plan, steps } }
}
