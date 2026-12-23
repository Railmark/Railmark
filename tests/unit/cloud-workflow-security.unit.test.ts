import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  authorizeCloudWorkflowExecution,
  isPostSignoffAction,
  requireCloudWorkflowAuthorization,
  WorkflowAuthorizationError,
} from '@/lib/cloud/workflow-authorization'
import {
  CLOUD_WORKFLOW_SCHEMA_VERSION,
  cloudWorkflowRecordCommand,
  createCloudWorkflowBackend,
  hasForbiddenCloudKey,
  serializeCloudWorkflowRecord,
} from '@/lib/cloud/workflow-record-repository'
import type { Checkpoint } from '@/lib/orchestration/checkpoint'

const rpcMock = vi.fn()
vi.mock('@/lib/cloud/supabase-client', () => ({
  getSupabase: () => ({ rpc: (...args: unknown[]) => {
    const result = Promise.resolve(rpcMock(...args))
    return Object.assign(result, { abortSignal: () => result })
  } }),
  isSupabaseConfigured: () => true,
}))

describe('Phase 1-B-F2 云端租约凭据隔离、schemaVersion 与可信授权', () => {
  beforeEach(() => { rpcMock.mockReset() })

  it('serializeCloudWorkflowRecord 附加 schemaVersion=1 并拦截禁止秘密字段', () => {
    const reqJson = JSON.parse(serializeCloudWorkflowRecord({ policy: { workflow: 'signed' } }, false))
    expect(reqJson.schemaVersion).toBe(CLOUD_WORKFLOW_SCHEMA_VERSION)
    expect(reqJson.policy).toEqual({ workflow: 'signed' })

    const lineJson = JSON.parse(serializeCloudWorkflowRecord({ policy: { workflow: 'light' } }, true))
    expect(lineJson).toEqual({ schemaVersion: 1, workflow: 'light' })

    const dirty = { policy: { workflow: 'signed' }, leaseToken: 'secret' } as unknown as Checkpoint
    expect(hasForbiddenCloudKey(dirty)).toBe(true)
    expect(() => serializeCloudWorkflowRecord(dirty, false)).toThrow(/FORBIDDEN_SECRET_FIELD/)

    // User string maps (evidence / resolutions / contracts) remain allowed even with arbitrary keys.
    expect(hasForbiddenCloudKey({ policy: {}, pending: { text: 'ok', evidence: { AC1: 'ok' }, resolutions: {}, contracts: { api: 'a:string' } } })).toBe(false)
  })

  it('createCloudWorkflowBackend 隔离两窗口凭据且不泄漏 leaseToken 到记录体', async () => {
    const issuedToken = 'tok_' + 'a'.repeat(60)
    rpcMock.mockImplementation(async (fn: string, params: Record<string, unknown>) => {
      if (fn === 'workflow_record_read') {
        return { data: { locked: false, revision: 1, body: '{}', leaseOwnerIsSelf: false }, error: null }
      }
      if (fn === 'workflow_lease_acquire') {
        expect(params.p_job_id).toBe('shared-job-1')
        expect(String(params.p_body)).not.toContain('leaseToken')
        return { data: { locked: true, revision: 2, leaseId: 'lid-1', leaseToken: issuedToken, expiresAt: '2027-01-01T00:00:00Z', serverNow: '2026-12-22T00:00:00Z' }, error: null }
      }
      if (fn === 'workflow_lease_renew') {
        expect(params.p_lease_id).toBe('lid-1')
        expect(params.p_lease_token).toBe(issuedToken)
        return { data: { locked: true, leaseId: 'lid-1', expiresAt: '2027-01-01T00:01:30Z', serverNow: '2026-12-22T00:00:20Z' }, error: null }
      }
      if (fn === 'workflow_lease_commit') {
        expect(params.p_action).toBe('complete')
        expect(params.p_lease_token).toBe(issuedToken)
        return { data: { locked: false, revision: 3, leaseId: 'lid-1', expiresAt: null, serverNow: '2026-12-22T00:00:30Z' }, error: null }
      }
      return { data: null, error: new Error('unexpected rpc ' + fn) }
    })

    const winA = createCloudWorkflowBackend(10, 'req:1')
    const winB = createCloudWorkflowBackend(10, 'req:1')

    const acq = await winA.command(1, JSON.stringify({ schemaVersion: 1, policy: {}, job: { id: 'shared-job-1', status: 'queued', at: 't', label: 'run' } }), 'shared-job-1')
    expect(acq.locked).toBe(true)
    expect(acq.revision).toBe(2)

    // Window B knows the same public jobId but has no private credential in its vault.
    await expect(winB.command(0, '', 'shared-job-1')).rejects.toThrow(/LEASE_CREDENTIAL_INVALID/)
    await expect(winB.command(2, JSON.stringify({ schemaVersion: 1, policy: {} }), 'shared-job-1')).rejects.toThrow(/LEASE_CREDENTIAL_INVALID/)

    // Window A renews and completes with its in-memory credential, then drops it.
    await expect(winA.command(0, '', 'shared-job-1')).resolves.toMatchObject({ locked: true })
    await expect(winA.command(2, JSON.stringify({ schemaVersion: 1, policy: {} }), 'shared-job-1')).resolves.toMatchObject({ locked: false, revision: 3 })
    await expect(winA.command(0, '', 'shared-job-1')).rejects.toThrow(/LEASE_CREDENTIAL_INVALID/)

    // Legacy wrapper rejects owner-based mutations.
    await expect(cloudWorkflowRecordCommand(10, 'req:1', 1, '{}', 'legacy-owner')).rejects.toThrow(/LEASE_CREDENTIALS_REQUIRED/)
  })

  it('authorizeCloudWorkflowExecution 区分签署前后动作并传递稳定错误语义', async () => {
    expect(isPostSignoffAction('clarify')).toBe(false)
    expect(isPostSignoffAction('spec_review')).toBe(false)
    expect(isPostSignoffAction('locate')).toBe(true)
    expect(isPostSignoffAction('edit')).toBe(true)

    rpcMock.mockResolvedValueOnce({
      data: { authorized: false, errorCode: 'SIGNOFF_STALE', message: '已变更', phase: 'post_signoff', serverNow: '2026-12-22T00:00:00Z' },
      error: null,
    })
    const denied = await authorizeCloudWorkflowExecution({ teamId: 10, requirementId: 99, action: 'edit', projectId: 1, group: 'backend', branch: 'feat/a' })
    expect(denied.authorized).toBe(false)

    rpcMock.mockResolvedValueOnce({
      data: { authorized: false, errorCode: 'DELIVERY_TARGET_MISMATCH', message: '目标不符', phase: 'post_signoff', serverNow: '2026-12-22T00:00:00Z' },
      error: null,
    })
    await expect(requireCloudWorkflowAuthorization({ teamId: 10, requirementId: 99, action: 'verify' })).rejects.toBeInstanceOf(WorkflowAuthorizationError)
  })
})
