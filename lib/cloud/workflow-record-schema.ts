import type { RunResult, Verification } from '../mygo-automation'
import type { Checkpoint } from '../orchestration/checkpoint'
import type { Target } from '../orchestration/delivery'
import { sha256Hex } from '../orchestration/hash'
import type { Policy } from '../orchestration/plan'
import type { Run } from '../orchestration/run'
import { readVerificationSummary } from './workflow-verification-dto'
import { restoreCloudReceipts } from './workflow-record-baseline'
import { REDACTED_MACHINE_OUTPUT } from './workflow-record-sanitize'
import { editedDraftSummary } from './workflow-content-boundary'
import {
  toCloudPolicyDTO,
  toCloudRunResultDTO,
  toCloudTargetDTO,
  toCloudVerificationDTO,
  toCloudWorkflowLineDTO,
  toCloudWorkflowRecordDTO,
} from './workflow-record-dto'
import {
  CLOUD_WORKFLOW_MAX_BYTES,
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  hasForbiddenCloudKey, isLegacyDeliveryKey,
  type CloudRunDTO,
  type CloudVerificationDTO,
  type CloudWorkflowLineDto,
  type CloudWorkflowRecordDto,
} from './workflow-record-types'

export {
  CLOUD_WORKFLOW_MAX_BYTES,
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  hasForbiddenCloudKey,
  type CloudWorkflowLineDto,
  type CloudWorkflowRecordDto,
}

export function sanitizeCloudTarget(target: Target): Target {
  return toCloudTargetDTO(target)
}

export function sanitizeCloudRunResult(result: RunResult): RunResult {
  return toCloudRunResultDTO(result)
}

export function sanitizeCloudVerification(check: Verification): Verification {
  return toCloudVerificationDTO(check)
}

export function sanitizeCloudCheckpoint(record: Checkpoint): CloudWorkflowRecordDto {
  return toCloudWorkflowRecordDTO(record)
}

const readCheck = (c: CloudVerificationDTO): CloudVerificationDTO => ({
  artifact: c.artifact, digest: c.digest, base: c.base, status: c.status, report: c.report, diff: '',
  ...(c.structured === undefined ? {} : { structured: readVerificationSummary(c.structured, c.status) }),
})

export function fromCloudRunDTO(dto: CloudRunDTO): Run {
  if (dto.snapshotHash && sha256Hex(dto.snapshot) !== dto.snapshotHash) {
    throw Error('云端签署快照校验失败，已拒绝加载')
  }
  return {
    ...(dto.runId ? { runId: dto.runId } : {}),
    plan: { ...dto.plan, pool: dto.plan.pool },
    snapshot: dto.snapshot,
    cursor: dto.cursor,
    log: dto.log.map(entry => ({
      ...entry,
      ...(entry.check ? { check: readCheck(entry.check) } : {}),
      ...(entry.product ? {
        product: { ...entry.product, ...(entry.product.check ? { check: readCheck(entry.product.check) } : {}) },
      } : {}),
    })),
    ...(dto.revision !== undefined ? { revision: dto.revision } : {}),
  }
}

export function fromCloudWorkflowRecordDTO(dto: CloudWorkflowRecordDto): Checkpoint {
  return {
    policy: dto.policy,
    ...(dto.job ? { job: dto.job } : {}),
    ...(dto.run ? { run: fromCloudRunDTO(dto.run) } : {}),
    ...(dto.previous ? { previous: dto.previous.map(fromCloudRunDTO) } : {}),
    ...(dto.pending ? { pending: { ...dto.pending, ...(dto.pending.text === REDACTED_MACHINE_OUTPUT ? { origin: 'bot' as const } :
      dto.pending.text === editedDraftSummary ? { origin: 'edited_bot' as const } : {}) } } : {}),
  }
}

export function fromCloudWorkflowLineDTO(raw: Record<string, unknown>, migrating = false): Policy {
  const policy = toCloudPolicyDTO(raw as Policy)
  if (migrating && raw.targetActors && typeof raw.targetActors === 'object' && !Array.isArray(raw.targetActors)) {
    for (const [key, actor] of Object.entries(raw.targetActors)) {
      if (isLegacyDeliveryKey(key) && Number.isSafeInteger(actor) && actor >= 0) (policy.targetActors ??= {})[key] = actor
    }
  }
  return policy
}

export function sanitizeCloudCheckpointRuntime(record: Checkpoint): Checkpoint {
  return fromCloudWorkflowRecordDTO(toCloudWorkflowRecordDTO(record))
}

export function sanitizeCloudLinePolicy(policy: Policy): CloudWorkflowLineDto {
  return toCloudWorkflowLineDTO(policy)
}

export function serializeCloudWorkflowRecord(record: Checkpoint, line: boolean): string {
  return serializeWithCloudBaseline(record, line)
}

export function serializeWithCloudBaseline(record: Checkpoint, line: boolean, baselineBody?: string): string {
  const source = line ? record.policy : record
  if (hasForbiddenCloudKey(source)) {
    throw new Error('[FORBIDDEN_SECRET_FIELD] 云端记录包含禁止的本机或秘密字段')
  }
  const payload = line ? toCloudWorkflowLineDTO(record.policy) : restoreCloudReceipts(record, toCloudWorkflowRecordDTO(record), baselineBody)
  if (hasForbiddenCloudKey(payload)) {
    throw new Error('[FORBIDDEN_SECRET_FIELD] 云端记录包含禁止的本机或秘密字段')
  }
  const json = JSON.stringify(payload)
  if (new TextEncoder().encode(json).byteLength > CLOUD_WORKFLOW_MAX_BYTES) {
    throw new Error('[INVALID_BODY] 编排记录超过 4 MiB 上限')
  }
  return json
}
