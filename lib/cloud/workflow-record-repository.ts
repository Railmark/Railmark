import type { Delivery } from '../mygo'
import { executionGrantSink } from '../orchestration/execution-lease'
import { readCheckpoint, type Checkpoint } from '../orchestration/checkpoint'
import { sha256Hex } from '../orchestration/hash'
import type { WorkflowRecordBackend, WorkflowRecordResult } from '../orchestration/journal'
import type { Policy } from '../orchestration/plan'
import { ensureCurrent, generation } from './scope'
import { cloudWorkflowHistory } from './workflow-history-client'
import {
  cloudWorkflowDraftSave,
  cloudWorkflowLeaseAcquire,
  cloudWorkflowLeaseCommit,
  cloudWorkflowLeaseRenew,
  cloudWorkflowRecordRead,
  createLeaseVault,
} from './workflow-lease'
import { toCloudWorkflowLineDTO, toCloudWorkflowRecordDTO } from './workflow-record-dto'
import { migrateLegacyCloudRecord, type LegacyMigrationResult, type LegacyMigrationStatus } from './workflow-record-migrate'
import {
  CLOUD_WORKFLOW_MAX_BYTES,
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  fromCloudWorkflowLineDTO,
  fromCloudWorkflowRecordDTO,
  hasForbiddenCloudKey,
  sanitizeCloudCheckpointRuntime,
  sanitizeCloudLinePolicy,
  sanitizeCloudRunResult,
  sanitizeCloudTarget,
  sanitizeCloudVerification,
  serializeCloudWorkflowRecord,
  serializeWithCloudBaseline,
  type CloudWorkflowLineDto,
  type CloudWorkflowRecordDto,
} from './workflow-record-schema'
import { CloudSnapshotUnsafeError } from './workflow-record-types'

export {
  CLOUD_WORKFLOW_MAX_BYTES,
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  CloudSnapshotUnsafeError,
  fromCloudWorkflowLineDTO,
  fromCloudWorkflowRecordDTO,
  hasForbiddenCloudKey,
  migrateLegacyCloudRecord,
  sanitizeCloudLinePolicy,
  sanitizeCloudRunResult,
  sanitizeCloudTarget,
  sanitizeCloudVerification,
  serializeCloudWorkflowRecord,
  toCloudWorkflowLineDTO,
  toCloudWorkflowRecordDTO,
}
export type {
  CloudWorkflowLineDto,
  CloudWorkflowRecordDto,
  LegacyMigrationResult,
  LegacyMigrationStatus,
}

export interface CloudWorkflowBackendOptions {
  targets?: readonly Delivery[]
  frozen?: boolean
}

export function sanitizeCloudCheckpoint(record: Checkpoint): Checkpoint {
  return sanitizeCloudCheckpointRuntime(record)
}

export function deserializeCloudWorkflowRecord(raw: string, line: boolean): Checkpoint {
  const parsed = JSON.parse(raw) as Record<string, unknown>
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error('工作流配置无效')
  }
  if (parsed.schemaVersion !== undefined) {
    if (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion > CLOUD_WORKFLOW_SCHEMA_VERSION || parsed.schemaVersion < 1) {
      throw Error('不支持的云端编排记录版本，已保留原始记录')
    }
  }
  if (line) return { policy: fromCloudWorkflowLineDTO(parsed, true) }
  const checked = readCheckpoint({ getItem: () => raw }, 'cloud')
  if (parsed.schemaVersion === CLOUD_WORKFLOW_SCHEMA_VERSION) {
    return fromCloudWorkflowRecordDTO(parsed as unknown as CloudWorkflowRecordDto)
  }
  return checked
}

function enforceCloudRpcBody(key: string, body: string, baseline?: string): string {
  if (!body) return ''
  let parsed: unknown
  try { parsed = JSON.parse(body) }
  catch { throw Error('[INVALID_BODY] 云端编排记录格式无效，已阻止写入') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error('[INVALID_BODY] 云端编排记录格式无效，已阻止写入')
  }
  const doc = parsed as Record<string, unknown>
  if (hasForbiddenCloudKey(doc)) {
    throw Error('[FORBIDDEN_SECRET_FIELD] 云端记录包含禁止的本机或秘密字段')
  }
  if (key.startsWith('line:')) {
    return serializeCloudWorkflowRecord({ policy: doc as Policy }, true)
  }
  for (const item of [...(Array.isArray(doc.previous) ? doc.previous : []), ...(doc.run ? [doc.run] : [])]) {
    if (item && typeof item === 'object') {
      const r = item as Record<string, unknown>
      if (typeof r.snapshotHash === 'string' && r.snapshotHash && typeof r.snapshot === 'string') {
        if (sha256Hex(r.snapshot) !== r.snapshotHash) {
          throw new CloudSnapshotUnsafeError('签署快照校验值不匹配，拒绝写入云端')
        }
      }
    }
  }
  return serializeWithCloudBaseline(doc as unknown as Checkpoint, false, baseline)
}

function parseJobStatus(body: string): string {
  try {
    const parsed = JSON.parse(body) as { job?: { status?: unknown } }
    return typeof parsed?.job?.status === 'string' ? parsed.job.status : ''
  } catch { return '' }
}

// Hardened wrapper for unleased read/probe and draft saves. Owner-based lease writes must use createCloudWorkflowBackend.
export async function cloudWorkflowRecordCommand(
  teamId: number,
  key: string,
  expected: number,
  body: string,
  owner: string,
  expectedToken?: number,
): Promise<WorkflowRecordResult> {
  const token = expectedToken ?? generation()
  ensureCurrent(token)
  if (owner) {
    throw new Error('[LEASE_CREDENTIALS_REQUIRED] 租约操作必须使用独立凭据 RPC')
  }
  if (!body) {
    return cloudWorkflowRecordRead(teamId, key, expected < 0, token)
  }
  return cloudWorkflowDraftSave(teamId, key, expected, enforceCloudRpcBody(key, body), token)
}

export function createCloudWorkflowBackend(
  teamId: number,
  key: string,
  token = generation(),
  options?: CloudWorkflowBackendOptions,
): WorkflowRecordBackend {
  const vault = createLeaseVault()
  let baseline: string | undefined

  function install(owner: string, cred: { leaseId: string, leaseToken: string, expiresAt: string }, now: string, started: number, sink = executionGrantSink(owner)) {
    const remaining = Date.parse(cred.expiresAt) - Date.parse(now)
    if (!(remaining > 0)) throw Error('云端租约已过期')
    const deadline = started + remaining
    vault.set(owner, cred, deadline)
    sink?.({ team: teamId, key, secret: cred, deadline, current: () => ensureCurrent(token),
      discard: () => vault.delete(owner) })
  }

  async function command(expected: number, body: string, owner: string, intent?: 'transition' | 'restart'): Promise<WorkflowRecordResult> {
    const started = performance.now()
    ensureCurrent(token)
    if (!owner) {
      if (!body) {
        const result = await cloudWorkflowRecordRead(teamId, key, expected < 0, token)
        if (expected >= 0) baseline = result.body
        return result
      }
      const safe = enforceCloudRpcBody(key, body, baseline)
      const result = await cloudWorkflowDraftSave(teamId, key, expected, safe, token, intent)
      baseline = safe
      return result
    }
    if (!body) {
      const cred = vault.get(owner)
      if (!cred) throw new Error('[LEASE_CREDENTIAL_INVALID] 当前窗口缺少有效租约凭据')
      const renewed = await cloudWorkflowLeaseRenew(teamId, key, cred, 90, token)
      if (vault.get(owner) === cred) install(owner, { ...cred, expiresAt: renewed.expiresAt }, renewed.serverNow, started)
      return { locked: true, revision: 0, body: '', leaseExpiresAt: renewed.expiresAt, serverNow: renewed.serverNow }
    }
    const safeBody = enforceCloudRpcBody(key, body, baseline)
    const status = parseJobStatus(safeBody)
    const existing = vault.get(owner)
    if (status === 'queued' && !existing) {
      const sink = executionGrantSink(owner)
      const acq = await cloudWorkflowLeaseAcquire(teamId, key, expected, safeBody, owner, 90, token)
      install(owner, { leaseId: acq.leaseId, leaseToken: acq.leaseToken, expiresAt: acq.expiresAt }, acq.serverNow, started, sink)
      return { locked: true, revision: acq.revision, body: '', leaseExpiresAt: acq.expiresAt, serverNow: acq.serverNow }
    }
    if (!existing) throw new Error('[LEASE_CREDENTIAL_INVALID] 当前窗口缺少有效租约凭据')
    const action = status === 'queued' || status === 'running' ? 'save' : status === 'interrupted' ? 'interrupt' : 'complete'
    let res
    try {
      res = await cloudWorkflowLeaseCommit(teamId, key, expected, safeBody, existing, action, 90, token)
    } catch (err) {
      if (action === 'save') throw err
      const latest = await cloudWorkflowRecordRead(teamId, key, false, token)
      if (latest.locked || latest.revision !== expected + 1 || latest.body !== safeBody) throw err
      baseline = latest.body
      vault.delete(owner)
      return latest
    }
    baseline = safeBody
    if (action !== 'save') vault.delete(owner)
    else if (vault.get(owner) && res.expiresAt) install(owner, { ...existing, expiresAt: res.expiresAt }, res.serverNow, started)
    return { locked: res.locked, revision: res.revision, body: '', leaseExpiresAt: res.expiresAt, serverNow: res.serverNow }
  }

  return {
    key,
    cloudTeamId: teamId,
    archives: key.startsWith('req:') ? cloudWorkflowHistory(teamId, key, token, raw => deserializeCloudWorkflowRecord(raw, false)) : undefined,
    command,
    serialize: (record, line) => serializeWithCloudBaseline(record, line, baseline),
    deserialize: deserializeCloudWorkflowRecord,
    migrate: (raw, record, meta) => {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      const result = migrateLegacyCloudRecord(parsed, record, {
        teamId,
        requirementId: key.startsWith('req:') ? Number(key.slice(4)) : undefined,
        targets: options?.targets,
        frozen: options?.frozen,
        fromLocalCache: meta.fromLocalCache,
        line: meta.line,
      })
      const readOnly = result.status === 'read_only_frozen' ||
        result.status === 'read_only_unmappable' ||
        result.status === 'read_only_sensitive'
      const confirmable = result.status === 'read_only_sensitive' &&
        !result.sensitiveFields.some(f => f === 'snapshot' || f.endsWith('.snapshot'))
      return { record: result.record, readOnly, notice: result.notice, status: result.status, confirmable }
    },
  }
}
