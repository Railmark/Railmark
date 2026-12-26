import type { WorkflowRecordResult, WorkflowWriteIntent } from '../orchestration/journal'
import { ensureCurrent, generation, subscribeScope } from './scope'
import { getSupabase } from './supabase-client'

export type WorkflowLeaseCommitAction = 'save' | 'complete' | 'interrupt' | 'release'

export interface WorkflowLeaseCredential {
  leaseId: string
  leaseToken: string
  expiresAt: string
}

export interface WorkflowLeaseAcquireResult extends WorkflowRecordResult {
  leaseId: string
  leaseToken: string
  expiresAt: string
  serverNow: string
}

export interface WorkflowLeaseRenewResult {
  locked: true
  leaseId: string
  expiresAt: string
  serverNow: string
}

export interface WorkflowLeaseCommitResult extends WorkflowRecordResult {
  leaseId: string
  expiresAt: string | null
  serverNow: string
}

// Per-window, memory-only credential vault keyed by public jobId.
// NEVER persisted to localStorage, Checkpoint JSON, logs, or error strings.
export function createLeaseVault() {
  const map = new Map<string, { cred: WorkflowLeaseCredential, timer: ReturnType<typeof setTimeout> }>()
  let unsubscribe: (() => void) | undefined
  const remove = (id: string) => {
    clearTimeout(map.get(id)?.timer)
    map.delete(id)
    if (!map.size) { unsubscribe?.(); unsubscribe = undefined }
  }
  return {
    get: (id: string) => map.get(id)?.cred,
    set(id: string, cred: WorkflowLeaseCredential, deadline: number) {
      clearTimeout(map.get(id)?.timer)
      const remaining = deadline - performance.now()
      if (!(remaining > 0)) { remove(id); throw Error('云端租约已过期') }
      map.set(id, { cred, timer: setTimeout(() => remove(id), remaining) })
      unsubscribe ??= subscribeScope(() => { for (const key of map.keys()) remove(key) })
    },
    delete: remove,
  }
}

function asRow(data: unknown): Record<string, unknown> {
  return (data ?? {}) as Record<string, unknown>
}

async function callRpc(fn: string, params: Record<string, unknown>, expectedToken?: number): Promise<Record<string, unknown>> {
  const token = expectedToken ?? generation()
  ensureCurrent(token)
  const request = getSupabase().rpc(fn, params)
  const { data, error } = await request.abortSignal(AbortSignal.timeout(8000))
  ensureCurrent(token)
  if (error) throw new Error(error.message)
  return asRow(data)
}

export async function cloudWorkflowRecordRead(
  teamId: number,
  key: string,
  probe = false,
  expectedToken?: number,
): Promise<WorkflowRecordResult> {
  const row = await callRpc('workflow_record_read', { p_team_id: teamId, p_key: key, p_probe: probe }, expectedToken)
  return {
    locked: Boolean(row.locked),
    revision: Number(row.revision ?? 0),
    body: typeof row.body === 'string' ? row.body : '',
    leaseExpiresAt: typeof row.leaseExpiresAt === 'string' ? row.leaseExpiresAt : null,
    leaseOwnerIsSelf: Boolean(row.leaseOwnerIsSelf),
    serverNow: typeof row.serverNow === 'string' ? row.serverNow : undefined,
  }
}

export async function cloudWorkflowDraftSave(
  teamId: number,
  key: string,
  expected: number,
  body: string,
  expectedToken?: number,
  intent?: WorkflowWriteIntent,
): Promise<WorkflowRecordResult> {
  const rpc = typeof intent === 'object' ? 'workflow_collab_restart' :
    intent === 'transition' ? 'workflow_transition' : intent === 'restart' ? 'workflow_history_restart' : 'workflow_draft_save'
  const params = { p_team_id: teamId, p_key: key, p_expected: expected, p_body: body }
  const row = await callRpc(rpc, typeof intent === 'object' ? {
    ...params, p_session_revision: intent.sessionRevision, p_signoff_revision: intent.signoffRevision,
    p_session_token: intent.leaseToken,
  } : params, expectedToken)
  if (typeof intent === 'object' && row.revision !== expected + 1) throw Error('云端未确认协作编排重启')
  return {
    locked: false,
    revision: Number(row.revision ?? 0),
    body: '',
    serverNow: typeof row.serverNow === 'string' ? row.serverNow : undefined,
  }
}

export async function cloudWorkflowLeaseAcquire(
  teamId: number,
  key: string,
  expected: number,
  body: string,
  jobId: string,
  ttlSeconds = 90,
  expectedToken?: number,
): Promise<WorkflowLeaseAcquireResult> {
  const row = await callRpc('workflow_lease_acquire', {
    p_team_id: teamId,
    p_key: key,
    p_expected: expected,
    p_body: body,
    p_job_id: jobId,
    p_ttl_seconds: ttlSeconds,
  }, expectedToken)
  const leaseId = typeof row.leaseId === 'string' ? row.leaseId : ''
  const leaseToken = typeof row.leaseToken === 'string' ? row.leaseToken : ''
  if (!leaseId || !leaseToken) throw new Error('[LEASE_CREDENTIAL_INVALID] 服务端未返回有效租约凭据')
  return {
    locked: true,
    revision: Number(row.revision ?? 0),
    body: '',
    leaseId,
    leaseToken,
    expiresAt: typeof row.expiresAt === 'string' ? row.expiresAt : '',
    serverNow: typeof row.serverNow === 'string' ? row.serverNow : '',
  }
}

export async function cloudWorkflowLeaseRenew(
  teamId: number,
  key: string,
  cred: Pick<WorkflowLeaseCredential, 'leaseId' | 'leaseToken'>,
  ttlSeconds = 90,
  expectedToken?: number,
): Promise<WorkflowLeaseRenewResult> {
  const row = await callRpc('workflow_lease_renew', {
    p_team_id: teamId,
    p_key: key,
    p_lease_id: cred.leaseId,
    p_lease_token: cred.leaseToken,
    p_ttl_seconds: ttlSeconds,
  }, expectedToken)
  return {
    locked: true,
    leaseId: typeof row.leaseId === 'string' ? row.leaseId : cred.leaseId,
    expiresAt: typeof row.expiresAt === 'string' ? row.expiresAt : '',
    serverNow: typeof row.serverNow === 'string' ? row.serverNow : '',
  }
}

export async function cloudWorkflowLeaseCommit(
  teamId: number,
  key: string,
  expected: number,
  body: string,
  cred: Pick<WorkflowLeaseCredential, 'leaseId' | 'leaseToken'>,
  action: WorkflowLeaseCommitAction,
  ttlSeconds = 90,
  expectedToken?: number,
): Promise<WorkflowLeaseCommitResult> {
  const row = await callRpc('workflow_lease_commit', {
    p_team_id: teamId,
    p_key: key,
    p_expected: expected,
    p_body: body,
    p_lease_id: cred.leaseId,
    p_lease_token: cred.leaseToken,
    p_action: action,
    p_ttl_seconds: ttlSeconds,
  }, expectedToken)
  return {
    locked: Boolean(row.locked),
    revision: Number(row.revision ?? 0),
    body: '',
    leaseId: typeof row.leaseId === 'string' ? row.leaseId : cred.leaseId,
    expiresAt: typeof row.expiresAt === 'string' ? row.expiresAt : null,
    serverNow: typeof row.serverNow === 'string' ? row.serverNow : '',
  }
}
