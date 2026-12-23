import { ensureCurrent, generation } from './scope'
import { getSupabase } from './supabase-client'
import type { WorkflowLeaseCredential } from './workflow-lease'

export type WorkflowAuthzAction =
  | 'clarify'
  | 'spec_review'
  | 'locate'
  | 'review'
  | 'edit'
  | 'verify'
  | 'recheck'
  | 'commit_result'

export type WorkflowAuthzErrorCode =
  | 'UNAUTHENTICATED'
  | 'TEAM_ACCESS_REVOKED'
  | 'REQUIREMENT_NOT_FOUND'
  | 'REQUIREMENT_CANCELED'
  | 'PARENT_CANCELED'
  | 'VERSION_RELEASED'
  | 'INVALID_ACTION'
  | 'SIGNOFF_MISSING'
  | 'SIGNOFF_PENDING'
  | 'SIGNOFF_INVALID_QUESTIONS'
  | 'SIGNOFF_SIGNER_REVOKED'
  | 'SIGNOFF_STALE'
  | 'SIGNOFF_REVISION_MISMATCH'
  | 'SNAPSHOT_MISMATCH'
  | 'DELIVERY_TARGET_MISMATCH'
  | 'LEASE_REQUIRED'
  | 'LEASE_NOT_FOUND'
  | 'LEASE_EXPIRED'
  | 'LEASE_OWNER_MISMATCH'
  | 'LEASE_CREDENTIAL_INVALID'

export interface WorkflowAuthzRequest {
  teamId: number
  requirementId: number
  action: WorkflowAuthzAction
  snapshot?: string
  stepId?: string
  runId?: string
  handoffRevision?: number
  projectId?: number
  group?: string
  branch?: string
  lease?: Pick<WorkflowLeaseCredential, 'leaseId' | 'leaseToken'>
}

export interface WorkflowAuthzSignoff {
  handoffRevision: number
  handoffStatus: 'confirmed' | 'continued'
  signerActorId: number
  signerActorName: string
  signedAt: string
  confirmEventId: number
  snapshotHash: string
  sourceHash: string
  signedSourceHash: string
}

export interface WorkflowAuthzDelivery {
  projectId: number
  projectName: string
  canonicalRemote: string
  group: string
  branch: string
  baseBranch: string
  pushTarget: string
}

export interface WorkflowAuthzGranted {
  authorized: true
  authzId: string
  teamId: number
  requirementId: number
  recordKey: string
  action: WorkflowAuthzAction
  phase: 'pre_signoff' | 'post_signoff'
  mode: 'readonly' | 'execute'
  actorId: number
  userId: string
  signoff: WorkflowAuthzSignoff | null
  delivery: WorkflowAuthzDelivery | null
  leaseValid: boolean
  leaseRequired: boolean
  leaseId: string | null
  leaseExpiresAt: string | null
  serverNow: string
  validUntil: string
  validForMs: number
  runId?: string
  stepId?: string
  epoch?: number
  round?: number
  executorActorId?: number
  executorKind?: 'bot' | 'human' | 'builtin_bot'
}

export interface WorkflowAuthzDenied {
  authorized: false
  errorCode: WorkflowAuthzErrorCode | string
  message: string
  phase?: 'pre_signoff' | 'post_signoff'
  handoffRevision?: number
  handoffStatus?: string
  serverNow: string
}

export type WorkflowAuthzResult = WorkflowAuthzGranted | WorkflowAuthzDenied

export class WorkflowAuthorizationError extends Error {
  readonly code: string
  readonly phase?: string

  constructor(denied: WorkflowAuthzDenied) {
    super(`[${denied.errorCode}] ${denied.message}`)
    this.name = 'WorkflowAuthorizationError'
    this.code = denied.errorCode
    this.phase = denied.phase
  }
}

export function isPostSignoffAction(action: WorkflowAuthzAction): boolean {
  return action !== 'clarify' && action !== 'spec_review'
}

export async function authorizeCloudWorkflowExecution(
  req: WorkflowAuthzRequest,
  expectedToken?: number,
): Promise<WorkflowAuthzResult> {
  const token = expectedToken ?? generation()
  ensureCurrent(token)
  const { data, error } = await getSupabase().rpc('workflow_execution_authorize', {
    p_team_id: req.teamId,
    p_requirement_id: req.requirementId,
    p_action: req.action,
    p_snapshot: req.snapshot ?? null,
    p_handoff_revision: req.handoffRevision ?? null,
    p_project_id: req.projectId ?? null,
    p_group: req.group ?? null,
    p_branch: req.branch ?? null,
    p_step_id: req.stepId ?? null,
    p_run_id: req.runId ?? null,
    p_lease_id: req.lease?.leaseId ?? null,
    p_lease_token: req.lease?.leaseToken ?? null,
  }).abortSignal(AbortSignal.timeout(8000))
  ensureCurrent(token)
  if (error) throw new Error(error.message)
  return data as WorkflowAuthzResult
}

export async function requireCloudWorkflowAuthorization(
  req: WorkflowAuthzRequest,
  expectedToken?: number,
): Promise<WorkflowAuthzGranted> {
  const result = await authorizeCloudWorkflowExecution(req, expectedToken)
  if (!result.authorized) throw new WorkflowAuthorizationError(result)
  return result
}
