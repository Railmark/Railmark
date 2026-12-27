import type { Message } from '../i18n'
import type { Change, Verification } from '../mygo-automation'
import type { Slot, Template } from '../orchestration/catalog'
import type { Step } from '../orchestration/plan'
import type { Job } from '../orchestration/queue'
import type { Entry, Expert } from '../orchestration/run'

export const CLOUD_WORKFLOW_SCHEMA_VERSION = 1 as const
export const CLOUD_WORKFLOW_MAX_BYTES = 4_194_304

export class CloudSnapshotUnsafeError extends Error {
  constructor(message = '签署快照含敏感凭据或本机路径，拒绝静默改写并阻止上云') {
    super(message)
    this.name = 'CloudSnapshotUnsafeError'
  }
}

export interface CloudVerificationSummary {
  status: 'passed' | 'failed' | 'manual'
  passedCount?: number
  failedCount?: number
  cases?: Array<{ id?: string, title: string, passed: boolean }>
  redacted: boolean
  reason?: string
}

export interface CloudPolicyDTO {
  workflow?: Template | number
  actorIds?: number[]
  bindings?: Record<string, number>
  experts?: Slot[]
  parallel?: boolean
  capabilities?: Record<string, string>
  targetActors?: Record<string, number>
  approvals?: Record<string, number>
}

export interface CloudJobDTO {
  id?: string
  label: string
  status: Job['status']
  at: string
  reason?: string
}

export interface CloudTargetDTO {
  projectId?: number
  directoryId: 0
  projectName: string
  branch: string
  group: string
}

export interface CloudStepDTO {
  id: string
  slot: Step['slot']
  label: string
  actorId?: number
  rejectTo?: string
  wave?: number
  targetActors?: Record<string, number>
  approverId?: number
  inputs?: string[]
  capability?: string
}

export interface CloudRiskDTO {
  level: number
  reasons: Message[]
  multi: boolean
  policy: CloudPolicyDTO
}

export interface CloudPlanDTO {
  teamId: number
  requirementId: number
  workflow: Template | number
  name: string
  steps: CloudStepDTO[]
  risk: CloudRiskDTO
  skipped: string[]
  cloud: true
  targets: CloudTargetDTO[]
  pool?: number[]
  explicitReturns: boolean
}

export interface CloudRunResultDTO {
  existing?: boolean
  artifact: string
  digest: string
  directory: ''
  branch: string
  baseCommit: string
  summary: string
  changes: Change[]
  moreChanges: boolean
}

export interface CloudVerificationDTO extends Pick<Verification, 'runs' | 'diffDigest' | 'scope' | 'existing'> {
  artifact: string
  digest: string
  base: string
  status: 'passed' | 'failed' | 'manual'
  report: string
  diff: ''
  structured?: CloudVerificationSummary
}

export interface CloudProductDTO {
  target: CloudTargetDTO
  result: CloudRunResultDTO
  check?: CloudVerificationDTO
}

export interface CloudOutputDTO {
  kind: string
  producer: string
  round: number
  revision?: number
  contracts?: Record<string, string>
  items: Array<{ id: string, text: string }>
}

export interface CloudFindingDTO {
  id: string
  verdict: string
  reason: string
}

export interface CloudEntryDTO {
  collabInputHash?: string
  collabApproval?: { summaryId: string, decisionId: string }
  step: CloudStepDTO
  round: number
  at: string
  kind: Entry['kind']
  by: string
  text: string
  output?: CloudOutputDTO
  contracts?: Record<string, string>
  approvedBy?: number
  product?: CloudProductDTO
  check?: CloudVerificationDTO
  findings?: CloudFindingDTO[]
  resolutions?: Record<string, string>
  expert?: Expert
  provider?: string
  model?: string
  evidence?: Record<string, string>
  operatorId?: number
}

export interface CloudRunDTO {
  runId?: string
  collabSessionId?: string
  plan: CloudPlanDTO
  snapshot: string
  snapshotHash: string
  cursor: number
  log: CloudEntryDTO[]
  revision?: number
}

export interface CloudPendingDTO {
  contracts?: Record<string, string>
  approvedBy?: number
  text: string
  evidence: Record<string, string>
  resolutions: Record<string, string>
}

export interface CloudWorkflowRecordDTO {
  schemaVersion: typeof CLOUD_WORKFLOW_SCHEMA_VERSION
  policy: CloudPolicyDTO
  job?: CloudJobDTO
  run?: CloudRunDTO
  previous?: CloudRunDTO[]
  pending?: CloudPendingDTO
}

export interface CloudWorkflowLineDTO extends CloudPolicyDTO {
  schemaVersion: typeof CLOUD_WORKFLOW_SCHEMA_VERSION
}

export type CloudWorkflowRecordDto = CloudWorkflowRecordDTO
export type CloudWorkflowLineDto = CloudWorkflowLineDTO

const FORBIDDEN_STRUCTURAL_KEYS: Record<string, true> = {
  leasetoken: true, lease_token: true, tokenhash: true, token_hash: true,
  leasesecret: true, lease_secret: true, servicerole: true, service_role: true,
  deviceconfig: true, device_config: true, privateconfig: true, private_config: true,
  localpath: true, local_path: true, spacekey: true, space_key: true,
  gitscope: true, git_scope: true, accesstoken: true, access_token: true,
  refreshtoken: true, refresh_token: true, leaseid: true, lease_id: true,
  apikey: true, api_key: true, password: true, passwd: true, authorization: true, privatekey: true, private_key: true,
}

export function hasForbiddenCloudKey(value: unknown, depth = 0): boolean {
  if (depth > 16 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(item => hasForbiddenCloudKey(item, depth + 1))
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (Object.hasOwn(FORBIDDEN_STRUCTURAL_KEYS, key.toLowerCase())) return true
    if (hasForbiddenCloudKey(nested, depth + 1)) return true
  }
  return false
}

export function isCloudDeliveryKey(key: string): boolean {
  try {
    const parsed = JSON.parse(key)
    return Array.isArray(parsed) && parsed.length === 3 && parsed[0] === 'project' &&
      typeof parsed[1] === 'number' && Number.isSafeInteger(parsed[1]) && parsed[1] > 0 &&
      typeof parsed[2] === 'string' && parsed[2].length > 0
  } catch { return false }
}

export function isLegacyDeliveryKey(key: string): boolean {
  try {
    const parsed = JSON.parse(key)
    return Array.isArray(parsed) && parsed.length === 2 &&
      typeof parsed[0] === 'number' && Number.isSafeInteger(parsed[0]) && parsed[0] >= 0 &&
      typeof parsed[1] === 'string' && parsed[1].length > 0
  } catch { return false }
}
