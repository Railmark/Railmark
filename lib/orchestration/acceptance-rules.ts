import { deliveryId, isCloudRun, type Product } from './delivery'
import type { Verification } from '../mygo-automation'
import type { Entry, Run } from './run'

export const ARTIFACT_ID_RE = /^[0-9]{8}-[0-9]+$/
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/
export const GIT_OID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export function isValidArtifactId(value: string | undefined): boolean {
  return typeof value === 'string' && ARTIFACT_ID_RE.test(value)
}

export function isValidSha256(value: string | undefined): boolean {
  return typeof value === 'string' && SHA256_HEX_RE.test(value)
}

export function isValidGitOid(value: string | undefined): boolean {
  return typeof value === 'string' && GIT_OID_RE.test(value)
}

export function isManualDeliveryReference(text: string | undefined): boolean {
  return !!text && /(?:https?:\/\/\S+|(?:PR|MR|commit|提交|工单)\s*[#:：]?\s*(?:\d+|[a-f0-9]{7,64})\b|\b[0-9a-f]{40}\b)/i.test(text)
}

export interface TrustedReceipt {
  deliverySession?: string
  capabilityChecks?: Array<{ tag: string, status: 'passed' | 'failed' | 'inconclusive', checks: number[] }>
  id?: number
  eventKind: 'freeze' | 'delivery_product' | 'manual_delivery' | 'verify_receipt' | 'tester_pass' | 'approval' | 'review_decision' | 'reject'
  teamId: number
  recordKey: string
  requirementId: number
  runId: string
  confirmEventId: number
  signedSourceHash: string
  transportHash: string
  epoch: number
  stepId: string
  round: number
  actorId: number
  userId?: string
  handoffRevision?: number | null
  projectId?: number | null
  groupName?: string | null
  branch?: string | null
  artifact?: string | null
  digest?: string | null
  baseCommit?: string | null
  status?: string | null
}

export interface AcceptanceIssue {
  code: string
  message: string
  targetId?: string
  clauseId?: string
}

export interface RoundMeta {
  freezeIndex: number
  rejectIndex: number
  roundStart: number
  coderPass?: Entry
  coderPassIndex: number
  testerPass?: Entry
  failedArtifacts: Set<string>
  failedDigestsByTarget: Map<string, Set<string>>
  invalidatedArtifacts: Set<string>
  editIndexByTarget: Map<string, number>
}

export function inspectRoundMeta(run: Run): RoundMeta {
  const cloud = isCloudRun(run)
  let freezeIndex = -1
  let rejectIndex = -1
  for (let i = 0; i < run.log.length; i++) {
    const e = run.log[i]
    if (e.kind === 'freeze') { freezeIndex = i; rejectIndex = -1 }
    if (e.kind === 'reject' && i > freezeIndex) rejectIndex = i
  }
  const roundStart = rejectIndex >= 0 ? rejectIndex + 1 : freezeIndex + 1
  const failedArtifacts = new Set<string>()
  const failedDigestsByTarget = new Map<string, Set<string>>()
  const invalidatedArtifacts = new Set<string>()
  const editIndexByTarget = new Map<string, number>()
  const artifactByTarget = new Map<string, { artifact: string, digest: string }>()
  let coderPass: Entry | undefined
  let coderPassIndex = -1
  let lastProductChange = -1

  for (let i = freezeIndex + 1; i < run.log.length; i++) {
    const e = run.log[i]
    if (e.kind === 'edit' && e.step.slot === 'coder' && e.product) {
      const id = deliveryId(e.product.target, cloud)
      const prev = artifactByTarget.get(id)
      if (prev && prev.artifact) invalidatedArtifacts.add(prev.artifact)
      artifactByTarget.set(id, { artifact: e.product.result.artifact, digest: e.product.result.digest })
      editIndexByTarget.set(id, i)
      lastProductChange = i
    }
    if (e.kind === 'verify' && e.step.slot === 'tester' && e.check) {
      if (i < roundStart) invalidatedArtifacts.add(e.check.artifact)
      if (e.check.status === 'failed') {
        failedArtifacts.add(e.check.artifact)
        for (const [id, info] of artifactByTarget) {
          if (info.artifact === e.check.artifact) {
            const set = failedDigestsByTarget.get(id) ?? new Set<string>()
            set.add(info.digest)
            failedDigestsByTarget.set(id, set)
          }
        }
      }
    }
    if (i >= roundStart && e.kind === 'pass' && e.step.slot === 'coder') {
      coderPass = e
      coderPassIndex = i
      if (i > lastProductChange) lastProductChange = i
    }
  }

  let testerPass: Entry | undefined
  for (let i = roundStart; i < run.log.length; i++) {
    const e = run.log[i]
    if (e.kind === 'pass' && e.step.slot === 'tester' && i >= Math.max(roundStart, lastProductChange)) {
      testerPass = e
    }
  }
  return {
    freezeIndex, rejectIndex, roundStart, coderPass, coderPassIndex, testerPass,
    failedArtifacts, failedDigestsByTarget, invalidatedArtifacts, editIndexByTarget,
  }
}

export function validateProductFields(product: Product, cloud: boolean): AcceptanceIssue[] {
  const issues: AcceptanceIssue[] = []
  const { target, result } = product
  const id = deliveryId(target, cloud)
  if (!result.artifact?.trim()) issues.push({ code: 'ARTIFACT_MISSING', message: `${target.projectName} 缺少交付副本标识`, targetId: id })
  if (!result.digest?.trim()) issues.push({ code: 'DIGEST_MISSING', message: `${target.projectName} 缺少交付摘要`, targetId: id })
  if (!result.baseCommit?.trim()) issues.push({ code: 'BASE_MISSING', message: `${target.projectName} 缺少基准提交标识`, targetId: id })
  if (!cloud) return issues
  if (!target.projectId || target.projectId <= 0 || !target.group?.trim() || !target.branch?.trim()) {
    issues.push({ code: 'TARGET_INVALID', message: `${target.projectName} 缺少有效云端项目、分组或分支归属`, targetId: id })
  }
  if (!isValidArtifactId(result.artifact)) {
    issues.push({ code: 'ARTIFACT_INVALID', message: `${target.projectName} 副本标识不符合生成格式`, targetId: id })
  }
  if (!isValidSha256(result.digest)) {
    issues.push({ code: 'DIGEST_INVALID', message: `${target.projectName} 摘要必须是有效 SHA-256`, targetId: id })
  }
  if (!isValidGitOid(result.baseCommit)) {
    issues.push({ code: 'BASE_INVALID', message: `${target.projectName} 基准提交不符合 Git 对象 ID 格式`, targetId: id })
  }
  if (result.directory) issues.push({ code: 'LOCAL_PATH_LEAK', message: `${target.projectName} 云端交付禁止携带本机目录`, targetId: id })
  if (target.directoryId !== 0) issues.push({ code: 'LOCAL_DIR_ID', message: `${target.projectName} 云端交付禁止携带本机目录编号`, targetId: id })
  return issues
}

export function validateCheckFields(product: Product, check: Verification | undefined, cloud: boolean): AcceptanceIssue[] {
  const id = deliveryId(product.target, cloud)
  if (!check) return [{ code: 'CHECK_MISSING', message: `${product.target.projectName} 尚未核验副本`, targetId: id }]
  const issues: AcceptanceIssue[] = []
  if (!check.artifact?.trim() || !check.digest?.trim() || !check.base?.trim()) {
    issues.push({ code: 'CHECK_EMPTY_FIELD', message: `${product.target.projectName} 验证回执缺少 artifact、digest 或 base`, targetId: id })
  }
  if (cloud && (!isValidArtifactId(check.artifact) || !isValidSha256(check.digest) || !isValidGitOid(check.base))) {
    issues.push({ code: 'CHECK_INVALID_FORMAT', message: `${product.target.projectName} 验证回执标识或摘要格式无效`, targetId: id })
  }
  if (check.artifact !== product.result.artifact || check.digest !== product.result.digest || check.base !== product.result.baseCommit ||
    !!check.existing !== !!product.result.existing) {
    issues.push({ code: 'CHECK_MISMATCH', message: '验真结果与当前交付不一致', targetId: id })
  }
  if (cloud && !check.report.trim()) issues.push({ code: 'CHECK_REPORT_MISSING', message: `${product.target.projectName} 验证报告为空`, targetId: id })
  if (!['failed', 'manual', 'passed'].includes(check.status)) {
    issues.push({ code: 'CHECK_STATUS_INVALID', message: `${product.target.projectName} 验证状态无效`, targetId: id })
  }
  if (check.status === 'failed') {
    issues.push({ code: 'CHECK_FAILED', message: `${product.target.projectName} 验证失败，请退回修改`, targetId: id })
  }
  return issues
}
