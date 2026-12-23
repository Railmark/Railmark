import type { Delivery } from '../mygo'
import type { Checkpoint, Pending } from '../orchestration/checkpoint'
import { deliveryId, isLocalBoundDelivery, targetOf, type Target } from '../orchestration/delivery'
import type { Output } from '../orchestration/outputs'
import type { Step } from '../orchestration/plan'
import type { Entry, Run } from '../orchestration/run'
import { toCloudPolicyDTO, toCloudWorkflowRecordDTO } from './workflow-record-dto'
import { detectSensitivePersonalCacheFields } from './workflow-record-sanitize'
import {
  CLOUD_WORKFLOW_SCHEMA_VERSION, CloudSnapshotUnsafeError,
  isCloudDeliveryKey, isLegacyDeliveryKey,
} from './workflow-record-types'

export type LegacyMigrationStatus =
  | 'current' | 'migrated' | 'read_only_frozen' | 'read_only_unmappable' | 'read_only_sensitive'

export interface LegacyMigrationResult {
  status: LegacyMigrationStatus
  record: Checkpoint
  notice?: string
  unmappedKeys: string[]
  sensitiveFields: string[]
}

export interface LegacyMigrationOptions {
  teamId?: number
  requirementId?: number
  targets?: readonly Delivery[]
  frozen?: boolean
  fromLocalCache?: boolean
  line?: boolean
}

function collectLegacyKeys(record: Checkpoint, cloudKeys?: Set<string>): string[] {
  const keys = new Set<string>()
  const add = (map?: Record<string, unknown>) => {
    if (!map) return
    for (const key of Object.keys(map)) {
      if (isLegacyDeliveryKey(key)) keys.add(key)
      else if (isCloudDeliveryKey(key)) cloudKeys?.add(key)
    }
  }
  add(record.policy.targetActors)
  add(record.pending?.contracts)
  add(record.pending?.evidence)
  for (const run of [...(record.previous ?? []), ...(record.run ? [record.run] : [])]) {
    for (const t of run.plan.targets ?? []) {
      if (t.projectId && t.projectId > 0) cloudKeys?.add(deliveryId(t, true))
      else keys.add(deliveryId(t, false))
    }
    for (const step of run.plan.steps) add(step.targetActors)
    add(run.plan.risk.policy.targetActors)
    for (const entry of run.log) {
      if (entry.product?.target && !(entry.product.target.projectId && entry.product.target.projectId > 0)) {
        keys.add(deliveryId(entry.product.target, false))
      }
      if (entry.product?.target.projectId) cloudKeys?.add(deliveryId(entry.product.target,true))
      add(entry.step.targetActors)
      add(entry.contracts)
      add(entry.evidence)
      add(entry.output?.contracts)
      for (const item of entry.output?.items ?? []) if (isLegacyDeliveryKey(item.id)) keys.add(item.id)
    }
  }
  return [...keys]
}

function resolveCandidate(
  group: string,
  directoryId: number,
  trusted: readonly Delivery[],
  fromLocalCache: boolean,
  branch?: string,
  projectName?: string,
): Delivery | undefined {
  const sameGroup = trusted.filter(d => d.projectId > 0 && d.group === group)
  if (!sameGroup.length) return undefined

  const compatible = (d: Delivery) =>
    (!branch || !d.branch || branch === d.branch) &&
    (!projectName || !d.projectName || projectName === d.projectName)

  // Local SQLite directoryId is machine-private and only trustworthy for this machine's localStorage cache.
  if (fromLocalCache && directoryId > 0) {
    const byDir = sameGroup.filter(d => isLocalBoundDelivery(d, true) && d.directoryId === directoryId)
    if (byDir.length === 1) return compatible(byDir[0]) ? byDir[0] : undefined
    if (byDir.length > 1) return undefined
  }

  // Unique repository in this group: match only when branch/projectName/local binding do not contradict.
  if (sameGroup.length === 1) {
    const only = sameGroup[0]
    if (!compatible(only)) return undefined
    if (fromLocalCache && directoryId > 0 && isLocalBoundDelivery(only, true) && only.directoryId !== directoryId) {
      return undefined
    }
    return only
  }

  // Multiple repos in the same group without a trusted local binding: never guess by projectName or pick a default.
  return undefined
}

function buildKeyMap(record: Checkpoint, trusted: readonly Delivery[], fromLocalCache: boolean) {
  const keyMap = new Map<string, Delivery>()
  const unmapped = new Set<string>()
  const targetByKey = new Map<string, Target[]>()

  for (const run of [...(record.previous ?? []), ...(record.run ? [record.run] : [])]) {
    const allTargets = [...(run.plan.targets ?? []), ...run.log.flatMap(e => e.product?.target ? [e.product.target] : [])]
    for (const target of allTargets) {
      if (target.projectId && target.projectId > 0) continue
      const key = deliveryId(target, false)
      const list = targetByKey.get(key) ?? []
      list.push(target)
      targetByKey.set(key, list)
    }
  }

  for (const [key, list] of targetByKey) {
    const ids = new Set<number>()
    let matched: Delivery | undefined
    let failed = false
    for (const t of list) {
      const candidate = resolveCandidate(t.group, t.directoryId, trusted, fromLocalCache, t.branch, t.projectName)
      if (!candidate) { failed = true; break }
      ids.add(candidate.projectId)
      matched = candidate
    }
    if (failed || !matched || ids.size !== 1) unmapped.add(key)
    else keyMap.set(key, matched)
  }

  for (const key of collectLegacyKeys(record)) {
    if (keyMap.has(key) || unmapped.has(key) || !isLegacyDeliveryKey(key)) continue
    const [dirId, group] = JSON.parse(key) as [number, string]
    const matched = resolveCandidate(group, dirId, trusted, fromLocalCache)
    if (matched) keyMap.set(key, matched)
    else unmapped.add(key)
  }

  // Never merge two distinct legacy keys (same group, different repos) into one cloud deliveryId.
  const reverse = new Map<string, string[]>()
  for (const [legacyKey, target] of keyMap) {
    const cloudKey = deliveryId(target, true)
    const list = reverse.get(cloudKey) ?? []
    list.push(legacyKey)
    reverse.set(cloudKey, list)
  }
  for (const legacyKeys of reverse.values()) {
    if (legacyKeys.length > 1) {
      for (const k of legacyKeys) { keyMap.delete(k); unmapped.add(k) }
    }
  }
  return { keyMap, unmappedKeys: [...unmapped] }
}

function remapMap<T>(map: Record<string, T> | undefined, keyMap: ReadonlyMap<string, Delivery>): Record<string, T> | undefined {
  if (!map) return undefined
  const out: Record<string, T> = {}
  for (const [key, value] of Object.entries(map)) {
    const mapped = keyMap.get(key)
    out[mapped ? deliveryId(mapped, true) : key] = value
  }
  return out
}

function remapTarget(target: Target, keyMap: ReadonlyMap<string, Delivery>): Target {
  if (target.projectId && target.projectId > 0) return targetOf(target, true)
  const mapped = keyMap.get(deliveryId(target, false))
  if (!mapped) return target
  return targetOf({
    projectId: mapped.projectId, directoryId: 0,
    projectName: mapped.projectName, branch: target.branch || mapped.branch, group: mapped.group,
  }, true)
}

const remapStep = (step: Step, keyMap: ReadonlyMap<string, Delivery>): Step =>
  step.targetActors ? { ...step, targetActors: remapMap(step.targetActors, keyMap) } : step

const remapOutput = (output: Output, keyMap: ReadonlyMap<string, Delivery>): Output => ({
  ...output,
  ...(output.contracts ? { contracts: remapMap(output.contracts, keyMap) } : {}),
  items: output.items.map(item => {
    const mapped = keyMap.get(item.id)
    return mapped ? { ...item, id: deliveryId(mapped, true) } : item
  }),
})

const remapEntry = (entry: Entry, keyMap: ReadonlyMap<string, Delivery>): Entry => ({
  ...entry,
  step: remapStep(entry.step, keyMap),
  ...(entry.product ? { product: { ...entry.product, target: remapTarget(entry.product.target, keyMap) } } : {}),
  ...(entry.contracts ? { contracts: remapMap(entry.contracts, keyMap) } : {}),
  ...(entry.evidence ? { evidence: remapMap(entry.evidence, keyMap) } : {}),
  ...(entry.output ? { output: remapOutput(entry.output, keyMap) } : {}),
})

const remapRun = (run: Run, keyMap: ReadonlyMap<string, Delivery>): Run => ({
  ...run,
  plan: {
    ...run.plan,
    cloud: true,
    risk: { ...run.plan.risk, policy: { ...run.plan.risk.policy, targetActors: remapMap(run.plan.risk.policy.targetActors, keyMap) } },
    targets: run.plan.targets?.map(t => remapTarget(t, keyMap)),
    steps: run.plan.steps.map(s => remapStep(s, keyMap)),
  },
  log: run.log.map(e => remapEntry(e, keyMap)),
})

const remapPending = (pending: Pending | undefined, keyMap: ReadonlyMap<string, Delivery>): Pending | undefined =>
  pending ? {
    ...pending,
    ...(pending.contracts ? { contracts: remapMap(pending.contracts, keyMap) } : {}),
    evidence: remapMap(pending.evidence, keyMap) ?? {},
  } : undefined

export function migrateLegacyCloudRecord(
  rawObj: Record<string, unknown>,
  record: Checkpoint,
  options: LegacyMigrationOptions = {},
): LegacyMigrationResult {
  const { targets = [], frozen = false, fromLocalCache = false, line = false } = options
  const runs = [...(record.previous ?? []), ...(record.run ? [record.run] : [])]
  if (runs.some(r => (options.teamId !== undefined && r.plan.teamId !== options.teamId) ||
    (options.requirementId !== undefined && r.plan.requirementId !== options.requirementId))) {
    return { status: 'read_only_unmappable', record, unmappedKeys: [], sensitiveFields: [],
      notice: '历史记录不属于当前团队或需求，已保留在本机，不允许同步。' }
  }
  const cloudKeys = new Set<string>()
  const legacyKeys = collectLegacyKeys(record, cloudKeys)
  if (fromLocalCache && [...cloudKeys].some(key => !targets.some(t => t.projectId > 0 && deliveryId(t,true) === key))) {
    return { status: 'read_only_unmappable', record, unmappedKeys: [...cloudKeys], sensitiveFields: [],
      notice: '历史交付目标不属于当前需求，已保留在本机，不允许同步。' }
  }
  if (fromLocalCache && frozen) return { status: 'read_only_frozen', record, unmappedKeys: [], sensitiveFields: [],
    notice: '当前需求已取消或所属版本已发布，旧版个人本地缓存仅以只读历史恢复，不会自动写入云端。' }
  const needsMigration = rawObj.schemaVersion !== CLOUD_WORKFLOW_SCHEMA_VERSION ||
    legacyKeys.length > 0 ||
    runs.some(r => !r.plan.cloud || (r.plan.targets ?? []).some(t => !(t.projectId && t.projectId > 0) || t.directoryId > 0))

  if (!needsMigration && !fromLocalCache) return { status: 'current', record, unmappedKeys: [], sensitiveFields: [] }

  const { keyMap, unmappedKeys } = buildKeyMap(record, targets, fromLocalCache)
  if (unmappedKeys.length > 0) {
    return {
      status: 'read_only_unmappable', record, unmappedKeys, sensitiveFields: [],
      notice: '检测到旧版历史编排记录，部分交付目标无法唯一映射到当前团队仓库，已保留原始记录并以只读历史打开；请重新核对目标或在「下次启动配置」中重新开始编排。',
    }
  }

  const remapped: Checkpoint = line
    ? { policy: toCloudPolicyDTO({ ...record.policy, targetActors: remapMap(record.policy.targetActors, keyMap) }) }
    : {
        ...record,
        policy: { ...record.policy, targetActors: remapMap(record.policy.targetActors, keyMap) },
        ...(record.run ? { run: remapRun(record.run, keyMap) } : {}),
        ...(record.previous ? { previous: record.previous.map(r => remapRun(r, keyMap)) } : {}),
        ...(record.pending ? { pending: remapPending(record.pending, keyMap) } : {}),
      }

  const leftoverKeys = Object.keys(remapped.policy.targetActors ?? {}).filter(k => !isCloudDeliveryKey(k))
  if (leftoverKeys.length > 0) {
    return {
      status: 'read_only_unmappable', record, unmappedKeys: leftoverKeys, sensitiveFields: [],
      notice: '旧版交付目标配置无法唯一映射，已保留原始记录并以只读历史打开，请重新确认配置。',
    }
  }

  if (fromLocalCache && !line) {
    const sensitiveFields = detectSensitivePersonalCacheFields(record)
    if (sensitiveFields.length > 0) {
      return {
        status: 'read_only_sensitive', record: remapped, unmappedKeys: [], sensitiveFields,
        notice: '检测到旧版个人本地缓存包含本机路径、原始输出或敏感内容，为避免自动共享给团队，已保留本地缓存并以只读历史打开；请确认脱敏后手动同步或重新开始编排。',
      }
    }
    try { toCloudWorkflowRecordDTO(remapped) }
    catch (err) {
      if (err instanceof CloudSnapshotUnsafeError) {
        return {
          status: 'read_only_sensitive', record, unmappedKeys: [], sensitiveFields: ['snapshot'],
          notice: err.message + '，已保留原始本地缓存并以只读历史打开。',
        }
      }
      throw err
    }
  }

  return { status: needsMigration ? 'migrated' : 'current', record: remapped, unmappedKeys: [], sensitiveFields: [] }
}
