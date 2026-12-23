import type { Delivery } from '../mygo'
import { isLocalBoundDelivery, deliveryId, products, type ArtifactProbeMap, type Product } from './delivery'
import { inspectRoundMeta, validateCheckFields, validateProductFields, type AcceptanceIssue } from './acceptance-rules'
import { validateDeliveryAndAcceptance, type TrustedReceipt } from './acceptance'
import type { Environment, Run } from './run'

export type DeliveryDeviceState =
  | 'web'
  | 'remote_missing'
  | 'local_present'
  | 'local_unbound'
  | 'local_invalid'
  | 'target_changed'
  | 'local_unavailable'
  | 'manual_only'

export interface DeliveryAssessment {
  id: string
  projectName: string
  group: string
  branch: string
  product?: Product
  mode: 'artifact' | 'manual'
  deviceState: DeliveryDeviceState
  verificationState: 'passed' | 'manual' | 'failed' | 'pending' | 'invalid'
  invalidated: boolean
  reason?: string
  issues: AcceptanceIssue[]
  canOpenHere: boolean
  canVerifyHere: boolean
  canReuseHere: boolean
  canRegenerateHere: boolean
}

export function assessDeliveries(
  run: Run,
  projects: Delivery[],
  cloud: boolean,
  desktop: boolean,
  localProbes: ArtifactProbeMap,
  probeError?: string,
  env?: Environment,
  trustedReceipts?: readonly TrustedReceipt[],
): { items: DeliveryAssessment[], acceptanceIssues: AcceptanceIssue[], invalidatedAny: boolean } {
  const current = products(run)
  const meta = inspectRoundMeta(run)
  const items: DeliveryAssessment[] = []
  const invalidatedAny = meta.invalidatedArtifacts.size > 0

  for (const [id, p] of current) {
    const live = projects.find(d => deliveryId(d, cloud) === id)
    const bound = Boolean(live && isLocalBoundDelivery(live, cloud))
    const planned = !run.plan.targets?.length || run.plan.targets.some(target => deliveryId(target, cloud) === id && target.branch === live?.branch)
    const probe = desktop ? localProbes.get(p.result.artifact) : undefined
    const issues: AcceptanceIssue[] = [
      ...validateProductFields(p, cloud),
      ...validateCheckFields(p, p.check, cloud),
    ]
    let deviceState: DeliveryDeviceState = 'web'
    let reason: string | undefined
    if (!desktop) {
      deviceState = 'web'
    } else if (probeError) {
      deviceState = 'local_unavailable'
      reason = probeError
      issues.push({ code: 'LOCAL_UNAVAILABLE', message: `${p.target.projectName} 本机副本探测失败：${probeError}`, targetId: id })
    } else if (!probe || probe.state === 'unavailable') {
      deviceState = 'local_unavailable'
      reason = probe?.reason ?? '探测异常'
      issues.push({ code: 'LOCAL_UNAVAILABLE', message: `${p.target.projectName} 本机副本探测异常：${reason}`, targetId: id })
    } else if (probe.state === 'invalid') {
      deviceState = 'local_invalid'
      reason = probe.reason ?? '凭据丢失或副本损坏'
      issues.push({ code: 'LOCAL_INVALID', message: `${p.target.projectName} 本机副本无效：${reason}`, targetId: id })
    } else if (probe.state === 'missing') {
      deviceState = 'remote_missing'
    } else if (!bound) {
      deviceState = 'local_unbound'
      reason = '本机存在副本但仓库绑定已清除或失效，请先恢复绑定'
      issues.push({ code: 'LOCAL_UNBOUND', message: `${p.target.projectName} ${reason}`, targetId: id })
    } else if (live?.branch !== p.target.branch) {
      deviceState = 'target_changed'
      reason = '绑定的目标分支已变化，请核对签署后重新生成副本'
      issues.push({ code: 'LOCAL_INVALID', message: reason, targetId: id })
    } else {
      deviceState = 'local_present'
    }
    const checkFailed = p.check?.status === 'failed'
    const checkInvalid = issues.some(i => i.code === 'CHECK_MISMATCH' || i.code === 'CHECK_INVALID_FORMAT' || i.code === 'CHECK_EMPTY_FIELD')
    const verificationState = checkFailed ? 'failed'
      : checkInvalid ? 'invalid'
      : !p.check ? 'pending'
      : p.check.status === 'passed' ? 'passed'
      : 'manual'
    items.push({
      id,
      projectName: p.target.projectName,
      group: p.target.group,
      branch: p.target.branch,
      product: p,
      mode: 'artifact',
      deviceState,
      verificationState,
      invalidated: meta.invalidatedArtifacts.has(p.result.artifact) || invalidatedAny,
      reason,
      issues,
      canOpenHere: desktop && (deviceState === 'local_present' || deviceState === 'local_unbound'),
      canVerifyHere: desktop && deviceState === 'local_present' && bound,
      canReuseHere: desktop && deviceState === 'local_present' && bound,
      canRegenerateHere: desktop && bound && planned && Boolean(run.revision && live?.branch) && (deviceState === 'remote_missing' || deviceState === 'local_invalid' || deviceState === 'target_changed'),
    })
  }

  for (const t of run.plan.targets ?? []) {
    const id = deliveryId(t, cloud)
    if (current.has(id)) continue
    const manualRef = meta.coderPass?.evidence?.[id]?.trim()
    items.push({
      id,
      projectName: t.projectName,
      group: t.group,
      branch: t.branch,
      mode: 'manual',
      deviceState: 'manual_only',
      verificationState: manualRef ? 'manual' : 'pending',
      invalidated: false,
      issues: manualRef ? [] : [{ code: 'DELIVERY_MISSING', message: `${t.projectName} 缺少交付副本或人工交付凭据`, targetId: id }],
      canOpenHere: false,
      canVerifyHere: false,
      canReuseHere: false,
      canRegenerateHere: false,
    })
  }

  const step = run.plan.steps[run.cursor]
  const acceptanceIssues = (step?.slot === 'review' || step?.slot === 'tester')
    ? validateDeliveryAndAcceptance(run, env, {
      stage: step.slot,
      desktop,
      projects,
      localProbes: probeError ? undefined : localProbes,
      trustedReceipts,
    }).issues
    : []

  return { items, acceptanceIssues, invalidatedAny }
}
