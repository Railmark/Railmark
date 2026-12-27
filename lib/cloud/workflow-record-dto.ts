import type { Message } from '../i18n'
import type { Finding, RunResult, Verification } from '../mygo-automation'
import { templates, type Slot, type Template } from '../orchestration/catalog'
import type { Checkpoint, Pending } from '../orchestration/checkpoint'
import type { Product, Target } from '../orchestration/delivery'
import { sha256Hex } from '../orchestration/hash'
import type { Output } from '../orchestration/outputs'
import type { Plan, Policy, Step } from '../orchestration/plan'
import type { Job } from '../orchestration/queue'
import type { Entry, Run } from '../orchestration/run'
import { entryOrigin, pendingDraft } from '../orchestration/content-origin'
import { inputHash, toCloudApproval, validateRunId } from './workflow-collab-dto'
import { verificationDTO } from './workflow-verification-dto'
import {
  assertSafeSignedSnapshot, machineText, REDACTED_ERROR_OUTPUT, REDACTED_MACHINE_OUTPUT,
  sanitizeCloudChanges, sanitizeHumanText, sanitizePendingText, sanitizeSafeToken,
} from './workflow-record-sanitize'
import {
  CLOUD_WORKFLOW_SCHEMA_VERSION, isCloudDeliveryKey, isLegacyDeliveryKey,
  type CloudEntryDTO, type CloudJobDTO, type CloudOutputDTO, type CloudPendingDTO,
  type CloudPlanDTO, type CloudPolicyDTO, type CloudProductDTO, type CloudRunDTO,
  type CloudRunResultDTO, type CloudStepDTO, type CloudTargetDTO, type CloudVerificationDTO,
  type CloudWorkflowLineDTO, type CloudWorkflowRecordDTO,
} from './workflow-record-types'

const VALID_TEMPLATES: Record<string, true> = Object.fromEntries(Object.keys(templates).map(k => [k, true]))
const VALID_SLOTS: Record<string, true> = { clarifier: true, spec_reviewer: true, architect: true, coder: true, contract: true, sql_review: true, tester: true, sre: true }
const VALID_STEP_SLOTS: Record<string, true> = { ...VALID_SLOTS, custom: true, freeze: true, review: true }
const VALID_EXPERTS: Record<string, true> = { contract: true, sql_review: true, sre: true }
const VALID_KINDS: Record<string, true> = { transfer: true, proposal: true, edit: true, verify: true, draft: true, pass: true, reject: true, freeze: true, error: true }
const VALID_JOB_STATUS: Record<string, true> = { queued: true, running: true, interrupted: true }

const posInt = (v: unknown): number | undefined => typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : undefined

function intRecord(value: unknown, cloudKeyOnly = false, allowZero = false): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const out: Record<string, number> = {}
  let count = 0
  for (const [key, v] of Object.entries(value)) {
    const num = allowZero && v === 0 ? 0 : posInt(v)
    const cleanKey = sanitizeSafeToken(key, 256)
    if (num === undefined || !cleanKey || (cloudKeyOnly && !isCloudDeliveryKey(cleanKey))) continue
    out[cleanKey] = num
    count++
  }
  return count > 0 ? out : undefined
}

function stringRecord(value: unknown, fn: (s: string) => string, dropLegacyKey = false): Record<string, string> {
  const out: Record<string, string> = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, v] of Object.entries(value)) {
    const cleanKey = sanitizeSafeToken(key, 256)
    if (!cleanKey || typeof v !== 'string' || (dropLegacyKey && isLegacyDeliveryKey(cleanKey))) continue
    out[cleanKey] = fn(v)
  }
  return out
}

export function toCloudPolicyDTO(policy: Policy | undefined): CloudPolicyDTO {
  const src = policy && typeof policy === 'object' ? policy : {}
  const out: CloudPolicyDTO = {}
  if (typeof src.workflow === 'string' && Object.hasOwn(VALID_TEMPLATES, src.workflow)) out.workflow = src.workflow as Template
  else if (posInt(src.workflow)) out.workflow = src.workflow
  if (Array.isArray(src.actorIds)) out.actorIds = src.actorIds.filter((id): id is number => Boolean(posInt(id)))
  const bindings = intRecord(src.bindings)
  if (bindings) out.bindings = bindings
  if (Array.isArray(src.experts)) out.experts = src.experts.filter((s): s is Slot => typeof s === 'string' && Object.hasOwn(VALID_SLOTS, s))
  if (typeof src.parallel === 'boolean') out.parallel = src.parallel
  if (src.capabilities && typeof src.capabilities === 'object') {
    const caps = stringRecord(src.capabilities, s => sanitizeSafeToken(s, 128))
    if (Object.keys(caps).length > 0) out.capabilities = caps
  }
  const targetActors = intRecord(src.targetActors, true, true)
  if (targetActors) out.targetActors = targetActors
  const approvals = intRecord(src.approvals, false, true)
  if (approvals) out.approvals = approvals
  return out
}

export function toCloudTargetDTO(target: Target): CloudTargetDTO {
  const projectId = posInt(target.projectId)
  return { ...(projectId ? { projectId } : {}), directoryId: 0, projectName: sanitizeSafeToken(target.projectName, 160), branch: sanitizeSafeToken(target.branch, 256), group: sanitizeSafeToken(target.group, 128) }
}

function toCloudStepDTO(step: Step): CloudStepDTO {
  const out: CloudStepDTO = {
    id: sanitizeSafeToken(step.id, 128),
    slot: typeof step.slot === 'string' && Object.hasOwn(VALID_STEP_SLOTS, step.slot) ? step.slot : 'custom',
    label: sanitizeSafeToken(step.label, 128),
  }
  if (posInt(step.actorId)) out.actorId = step.actorId
  const rejectTo = sanitizeSafeToken(step.rejectTo, 128)
  if (rejectTo) out.rejectTo = rejectTo
  if (typeof step.wave === 'number' && Number.isSafeInteger(step.wave) && step.wave >= 0) out.wave = step.wave
  const targetActors = intRecord(step.targetActors, true)
  if (targetActors) out.targetActors = targetActors
  if (posInt(step.approverId)) out.approverId = step.approverId
  if (Array.isArray(step.inputs)) out.inputs = step.inputs.map(id => sanitizeSafeToken(id, 128)).filter(Boolean)
  const capability = sanitizeSafeToken(step.capability, 128)
  if (capability) out.capability = capability
  return out
}

export function toCloudRunResultDTO(result: RunResult): CloudRunResultDTO {
  const changes = sanitizeCloudChanges(result.changes)
  const fallback = changes.length > 0
    ? `变更 ${changes.length} 个文件（机器摘要已脱敏，完整输出请在生成副本的桌面设备查看）`
    : REDACTED_MACHINE_OUTPUT
  return {
    ...(result.existing === true && !changes.length && !result.moreChanges && { existing: true }),
    artifact: sanitizeSafeToken(result.artifact, 128),
    digest: sanitizeSafeToken(result.digest, 128),
    directory: '',
    branch: sanitizeSafeToken(result.branch, 256),
    baseCommit: sanitizeSafeToken(result.baseCommit, 128),
    summary: fallback,
    changes,
    moreChanges: Boolean(result.moreChanges),
  }
}

export function toCloudVerificationDTO(check: Verification): CloudVerificationDTO {
  return verificationDTO(check)
}

function toCloudOutputDTO(output: Output, machineOrigin: boolean): CloudOutputDTO {
  const out: CloudOutputDTO = {
    kind: sanitizeSafeToken(output.kind, 64),
    producer: sanitizeSafeToken(output.producer, 128),
    round: typeof output.round === 'number' && Number.isSafeInteger(output.round) ? output.round : 1,
    items: Array.isArray(output.items)
      ? output.items.map(item => ({
          id: isLegacyDeliveryKey(item.id) ? sanitizeSafeToken(output.producer, 128) : sanitizeSafeToken(item.id, 256),
          text: machineOrigin ? REDACTED_MACHINE_OUTPUT : sanitizeHumanText(item.text),
        }))
      : [],
  }
  if (posInt(output.revision)) out.revision = output.revision
  if (output.contracts && typeof output.contracts === 'object') {
    const contracts = stringRecord(output.contracts, machineOrigin ? () => REDACTED_MACHINE_OUTPUT : sanitizeHumanText, true)
    if (Object.keys(contracts).length > 0) out.contracts = contracts
  }
  return out
}

function toCloudEntryDTO(entry: Entry, draft: Entry | undefined): CloudEntryDTO {
  const kind = Object.hasOwn(VALID_KINDS, entry.kind) ? entry.kind : 'draft'
  const inferred = entryOrigin(entry, draft?.text === REDACTED_MACHINE_OUTPUT ? undefined : draft)
  const origin = kind === 'pass' || kind === 'reject' ? entry.origin ?? inferred : inferred, machineEntry = origin !== 'human'
  const product: CloudProductDTO | undefined = entry.product ? {
    target: toCloudTargetDTO(entry.product.target),
    result: toCloudRunResultDTO(entry.product.result),
    ...(entry.product.check ? { check: toCloudVerificationDTO(entry.product.check) } : {}),
  } : undefined
  const check = entry.check ? toCloudVerificationDTO(entry.check) : undefined

  let text: string
  if (kind === 'edit' && product) {
    const editSummary = [
      product.target.projectName, product.target.branch, product.result.baseCommit,
      product.result.summary, ...product.result.changes.map(c => `${c.status} ${c.path}`),
    ].filter(Boolean).join('\n')
    text = editSummary || REDACTED_MACHINE_OUTPUT
  } else if (kind === 'verify' && check) {
    text = `独立验证 · ${check.status}`
  } else if (kind === 'error') {
    text = REDACTED_ERROR_OUTPUT
  } else if (machineEntry) {
    text = machineText(origin)
  } else {
    text = sanitizeHumanText(entry.text)
  }

  const out: CloudEntryDTO = {
    step: toCloudStepDTO(entry.step),
    round: typeof entry.round === 'number' && Number.isSafeInteger(entry.round) ? entry.round : 1,
    at: sanitizeSafeToken(entry.at, 64),
    kind,
    by: sanitizeSafeToken(entry.by, 128),
    text,
  }
  if (entry.output) out.output = toCloudOutputDTO(entry.output, machineEntry)
  if (entry.contracts) out.contracts = stringRecord(entry.contracts, sanitizeHumanText, true)
  if (posInt(entry.approvedBy)) out.approvedBy = entry.approvedBy
  if (entry.collabApproval) out.collabApproval = toCloudApproval(entry.collabApproval, out)
  if (product) out.product = product
  if (check) out.check = check
  if (Array.isArray(entry.findings)) {
    out.findings = entry.findings.map((f: Finding) => ({
      id: sanitizeSafeToken(f.id, 64),
      verdict: ['supported', 'failed', 'unverified'].includes(f.verdict) ? f.verdict : 'unverified',
      reason: '复核详情仅保存在执行设备',
    }))
  }
  if (entry.resolutions) out.resolutions = stringRecord(entry.resolutions, sanitizeHumanText)
  if (typeof entry.expert === 'string' && Object.hasOwn(VALID_EXPERTS, entry.expert)) out.expert = entry.expert
  if (entry.provider) out.provider = sanitizeSafeToken(entry.provider, 64)
  if (entry.model) out.model = sanitizeSafeToken(entry.model, 128)
  if (entry.evidence) out.evidence = stringRecord(entry.evidence, sanitizeHumanText, true)
  if (posInt(entry.operatorId)) out.operatorId = entry.operatorId
  if (kind === 'edit' && entry.collabInputHash) out.collabInputHash = inputHash(entry.collabInputHash)
  return out
}

function toCloudPlanDTO(plan: Plan): CloudPlanDTO {
  const workflow: Template | number = typeof plan.workflow === 'string' && Object.hasOwn(VALID_TEMPLATES, plan.workflow)
    ? plan.workflow as Template
    : posInt(plan.workflow) ?? 'full'
  const out: CloudPlanDTO = {
    teamId: posInt(plan.teamId) ?? 0,
    requirementId: posInt(plan.requirementId) ?? 0,
    workflow,
    name: sanitizeSafeToken(plan.name, 160),
    steps: Array.isArray(plan.steps) ? plan.steps.map(toCloudStepDTO) : [],
    risk: {
      level: typeof plan.risk?.level === 'number' && Number.isFinite(plan.risk.level) ? plan.risk.level : 2,
      reasons: Array.isArray(plan.risk?.reasons)
        ? plan.risk.reasons.map(r => sanitizeSafeToken(r, 64)).filter(Boolean) as Message[]
        : [],
      multi: Boolean(plan.risk?.multi),
      policy: toCloudPolicyDTO(plan.risk?.policy),
    },
    skipped: Array.isArray(plan.skipped) ? plan.skipped.map(s => sanitizeSafeToken(s, 128)).filter(Boolean) : [],
    cloud: true,
    targets: Array.isArray(plan.targets) ? plan.targets.map(toCloudTargetDTO) : [],
    explicitReturns: Boolean(plan.explicitReturns),
  }
  if (Array.isArray(plan.pool)) out.pool = plan.pool.filter((id): id is number => Boolean(posInt(id)))
  return out
}

function cloudLog(entries: Entry[]) {
  const drafts = new Map<string, Entry>()
  return entries.map(entry => {
    const prior = drafts.get(entry.step.id)
    const dto = toCloudEntryDTO(entry, prior?.round === entry.round ? prior : undefined)
    if (entry.kind === 'draft' && !entry.expert) drafts.set(entry.step.id, entry)
    if (['pass', 'reject', 'proposal'].includes(entry.kind)) drafts.delete(entry.step.id)
    return dto
  })
}

function toCloudRunDTO(run: Run): CloudRunDTO {
  const snapshot = assertSafeSignedSnapshot(run.snapshot)
  return {
    ...(run.runId ? { runId: validateRunId(run.runId) } : {}),
    ...(run.collabSessionId ? { collabSessionId: validateRunId(run.collabSessionId) } : {}),
    plan: toCloudPlanDTO(run.plan),
    snapshot,
    snapshotHash: sha256Hex(snapshot),
    cursor: Number.isSafeInteger(run.cursor) && run.cursor >= 0 ? run.cursor : 0,
    log: cloudLog(run.log),
    ...(posInt(run.revision) ? { revision: run.revision } : {}),
  }
}

export function toCloudWorkflowRecordDTO(record: Checkpoint): CloudWorkflowRecordDTO {
  const out: CloudWorkflowRecordDTO = {
    schemaVersion: CLOUD_WORKFLOW_SCHEMA_VERSION,
    policy: toCloudPolicyDTO(record.policy),
  }
  if (record.job) {
    const job: Job = record.job
    const id = typeof job.id === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(job.id) ? job.id : undefined
    const dto: CloudJobDTO = {
      ...(id ? { id } : {}),
      label: sanitizeSafeToken(job.label, 160) || '编排任务',
      status: Object.hasOwn(VALID_JOB_STATUS, job.status) ? job.status : 'interrupted',
      at: sanitizeSafeToken(job.at, 64),
      ...(job.reason ? { reason: REDACTED_ERROR_OUTPUT } : {}),
    }
    out.job = dto
  }
  if (record.previous?.length) out.previous = record.previous.map(toCloudRunDTO)
  if (record.run) out.run = toCloudRunDTO(record.run)
  if (record.pending) {
    const p: Pending = record.pending
    const draft = pendingDraft(record.run)
    const machine = p.origin ? p.origin !== 'human' : draft && draft.text !== REDACTED_MACHINE_OUTPUT
    const dto: CloudPendingDTO = {
      text: p.text && machine ? machineText(p.origin) : sanitizePendingText(p.text),
      evidence: stringRecord(p.evidence, sanitizeHumanText, true),
      resolutions: stringRecord(p.resolutions, sanitizeHumanText),
      ...(p.contracts ? { contracts: stringRecord(p.contracts, sanitizeHumanText, true) } : {}),
      ...(posInt(p.approvedBy) ? { approvedBy: p.approvedBy } : {}),
    }
    out.pending = dto
  }
  return out
}

export function toCloudWorkflowLineDTO(policy: Policy): CloudWorkflowLineDTO {
  return { schemaVersion: CLOUD_WORKFLOW_SCHEMA_VERSION, ...toCloudPolicyDTO(policy) }
}
