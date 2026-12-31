import { sha256Hex } from './hash'
import { capabilityVerdicts } from './acceptance-capabilities'
import { sameSignedSnapshot } from './signed-snapshot'
import { deliveryId, isCloudRun, isLocalBoundDelivery, products, type ArtifactProbeMap, type Product } from './delivery'
import type { Delivery } from '../mygo'
import { clauses, reviewFindings, type Entry, type Environment, type Run } from './run'
import {
  inspectRoundMeta,
  isManualDeliveryReference,
  validateCheckFields,
  validateProductFields,
  type AcceptanceIssue,
  type TrustedReceipt,
} from './acceptance-rules'

export {
  ARTIFACT_ID_RE,
  GIT_OID_RE,
  SHA256_HEX_RE,
  inspectRoundMeta,
  isValidArtifactId,
  isValidGitOid,
  isValidSha256,
  validateCheckFields,
  validateProductFields,
  type AcceptanceIssue,
  type RoundMeta,
  type TrustedReceipt,
} from './acceptance-rules'

export interface AcceptanceValidationOptions {
  stage: 'tester' | 'review'
  desktop?: boolean
  projects?: Delivery[]
  localProbes?: ArtifactProbeMap
  trustedReceipts?: readonly TrustedReceipt[]
  requireTrustedReceipts?: boolean
  pendingEvidence?: Record<string, string>
  pendingResolutions?: Record<string, string>
}

function validateTrustedChain(
  run: Run,
  currentProducts: Map<string, Product>,
  testerPass: Entry | undefined,
  receipts: readonly TrustedReceipt[],
  issues: AcceptanceIssue[],
) {
  const epoch = run.log.filter(e => e.kind === 'freeze' || e.kind === 'reject').length
  const transportHash = sha256Hex(run.snapshot)
  const scoped = receipts.filter(r => r.teamId === run.plan.teamId && r.recordKey === `req:${run.plan.requirementId}` &&
    r.requirementId === run.plan.requirementId && !!run.runId && r.runId === run.runId &&
    r.handoffRevision === run.revision && r.transportHash === transportHash)
  const freeze = scoped.findLast(r => r.eventKind === 'freeze' && r.confirmEventId > 0 && /^[0-9a-f]{64}$/.test(r.signedSourceHash))
  if (!freeze) {
    issues.push({ code: 'TRUSTED_FREEZE_MISSING', message: '缺少服务端确认的需求签署回执' })
    return
  }
  const chain = scoped.filter(r => r.confirmEventId === freeze.confirmEventId && r.signedSourceHash === freeze.signedSourceHash && r.epoch === epoch)
  try {
    const independent = capabilityVerdicts(freeze, chain)
    for (const [tag, status] of independent ?? []) {
      if (status !== 'passed') issues.push({ code: 'CAPABILITY_EVIDENCE_MISSING',
        message: tag + (status === 'failed' ? ' 独立验证失败，请退回修复' : ' 缺少当前构建的独立验证回执'), clauseId: tag })
    }
  } catch {
    issues.push({ code: 'CAPABILITY_EVIDENCE_INVALID', message: '独立验证回执与交付目标不一致' })
  }
  if (testerPass && !chain.some(r => r.eventKind === 'tester_pass' && r.round === testerPass.round && r.stepId === testerPass.step.id))
    issues.push({ code: 'TRUSTED_TESTER_MISSING', message: '缺少当前服务端正式测试通过回执' })
  if (!run.plan.targets?.length && !chain.some(r => r.eventKind === 'manual_delivery' && r.projectId == null))
    issues.push({ code: 'TRUSTED_DELIVERY_MISSING', message: '缺少当前服务端人工交付回执' })
  for (const t of run.plan.targets ?? []) {
    if (!currentProducts.has(deliveryId(t, true)) && !chain.some(r => r.eventKind === 'manual_delivery' &&
      r.projectId === t.projectId && r.branch === t.branch && r.groupName === t.group))
      issues.push({ code: 'TRUSTED_DELIVERY_MISSING', message: `${t.projectName} 缺少服务端人工交付凭据` })
  }

  const testerSteps = new Set(run.plan.steps.filter(s => s.slot === 'tester').map(s => s.id))
  for (const [id, p] of currentProducts) {
    const delivery = chain.findLast(r => (r.eventKind === 'delivery_product' || r.eventKind === 'manual_delivery') &&
      r.projectId === p.target.projectId && r.groupName === p.target.group && r.branch === p.target.branch)
    if (delivery?.eventKind !== 'delivery_product' || !delivery.id || delivery.artifact !== p.result.artifact ||
      delivery.digest !== p.result.digest || delivery.baseCommit !== p.result.baseCommit) {
      issues.push({ code: 'TRUSTED_DELIVERY_MISSING', message: `${p.target.projectName} 缺少服务端受约束的交付产物回执`, targetId: id })
      continue
    }
    if (!p.check) continue
    const deliverySeq = delivery.id
    const matches = chain.filter(r =>
      r.eventKind === 'verify_receipt' && (r.id ?? 0) > deliverySeq && testerSteps.has(r.stepId) &&
      r.projectId === p.target.projectId && r.groupName === p.target.group && r.branch === p.target.branch &&
      r.artifact === p.result.artifact && r.digest === p.result.digest && r.baseCommit === p.result.baseCommit &&
      (!testerPass || (r.stepId === testerPass.step.id && r.round === testerPass.round)))
    if (!matches.length) {
      issues.push({ code: 'TRUSTED_VERIFY_MISSING', message: `${p.target.projectName} 缺少当前测试轮次的服务端验证回执`, targetId: id })
      continue
    }
    const ordered = [...matches].sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
    const latest = ordered.at(-1)!
    if (ordered.some(r => r.status === 'failed') && p.check.status === 'manual') {
      issues.push({ code: 'TRUSTED_VERIFY_DOWNGRADE', message: `${p.target.projectName} 服务端存在失败回执，不能降级为 manual`, targetId: id })
    } else if (ordered.some(r => r.status === 'failed')) {
      issues.push({ code: 'TRUSTED_VERIFY_FAILED', message: `${p.target.projectName} 本轮交付已有失败回执，请修复后重新验证`, targetId: id })
    } else if (latest.status !== p.check.status) {
      issues.push({ code: 'TRUSTED_VERIFY_MISMATCH', message: `${p.target.projectName} 验证状态与服务端回执不一致`, targetId: id })
    }
  }
}

export function validateDeliveryAndAcceptance(run: Run, env: Environment | undefined, opts: AcceptanceValidationOptions) {
  const cloud = isCloudRun(run) || Boolean(env?.cloud)
  const issues: AcceptanceIssue[] = []
  const meta = inspectRoundMeta(run)
  const current = products(run)
  const hasCoder = run.plan.steps.some(s => s.slot === 'coder')
  const manualOnly = hasCoder && current.size === 0

  if (cloud && hasCoder && (!run.revision || run.revision <= 0)) {
    issues.push({ code: 'REVISION_MISSING', message: '缺少已确认的需求签署版本' })
  }
  if (cloud && run.plan.teamId <= 0) issues.push({ code: 'TEAM_INVALID', message: '缺少有效云端团队归属' })
  if (cloud && run.plan.requirementId <= 0) issues.push({ code: 'REQ_INVALID', message: '缺少有效需求编号' })
  if (env && !sameSignedSnapshot(run.snapshot, env.snapshot)) issues.push({ code: 'SNAPSHOT_STALE', message: '需求内容已变化，签署已失效' })

  if (cloud && hasCoder && !run.plan.targets?.length && !isManualDeliveryReference(meta.coderPass?.text)) {
    issues.push({ code: 'DELIVERY_MISSING', message: '没有绑定项目时也需要明确的人工交付凭据' })
  }
  if (hasCoder && run.plan.targets?.length) {
    const singleTarget = run.plan.targets.length === 1
    for (const t of run.plan.targets) {
      const id = deliveryId(t, cloud)
      const manualRef = meta.coderPass?.evidence?.[id]?.trim() || (singleTarget ? meta.coderPass?.text?.trim() : '')
      if (!current.has(id) && (!manualRef || (cloud && !isManualDeliveryReference(manualRef)))) {
        issues.push({ code: 'DELIVERY_MISSING', message: `${t.projectName} 缺少交付副本或人工交付凭据`, targetId: id })
      }
    }
  }

  for (const [id, p] of current) {
    issues.push(...validateProductFields(p, cloud))
    issues.push(...validateCheckFields(p, p.check, cloud))
    if (p.check?.status === 'manual' && meta.failedArtifacts.has(p.result.artifact)) {
      issues.push({ code: 'FAILED_OVERRIDDEN', message: `${p.target.projectName} 已有失败验证记录，不能被 manual 覆盖`, targetId: id })
    }
    if (meta.failedDigestsByTarget.get(id)?.has(p.result.digest)) {
      issues.push({ code: 'UNCHANGED_FAILED_DIGEST', message: `${p.target.projectName} 验证失败后内容摘要未变化，不得重新通过`, targetId: id })
    }
    if (cloud && opts.desktop && opts.localProbes) {
      const probe = opts.localProbes.get(p.result.artifact)
      if (!probe || probe.state === 'unavailable') {
        issues.push({ code: 'LOCAL_UNAVAILABLE', message: `${p.target.projectName} 本机副本探测异常${probe?.reason ? '：' + probe.reason : ''}`, targetId: id })
      } else if (probe.state === 'invalid') {
        issues.push({ code: 'LOCAL_INVALID', message: `${p.target.projectName} 本机副本无效或凭据丢失${probe.reason ? '：' + probe.reason : ''}`, targetId: id })
      } else if (probe.state === 'present') {
        const live = opts.projects?.find(d => deliveryId(d, true) === id)
        if (!live || !isLocalBoundDelivery(live, true)) {
          issues.push({ code: 'LOCAL_UNBOUND', message: `${p.target.projectName} 本机存在副本但仓库绑定失效，请恢复绑定后复验`, targetId: id })
        }
      }
    }
  }

  const items = clauses(run.snapshot)
  const evidence = opts.stage === 'tester' ? (opts.pendingEvidence ?? {}) : (meta.testerPass?.evidence ?? {})
  const resolutions = opts.stage === 'tester' ? (opts.pendingResolutions ?? {}) : (meta.testerPass?.resolutions ?? {})
  if (opts.stage === 'review' && hasCoder && !meta.testerPass) {
    issues.push({ code: 'TESTER_PASS_MISSING', message: '缺少当前轮次的正式测试通过记录' })
  }
  const needsTestEvidence = opts.stage === 'tester' || hasCoder || run.plan.steps.some(s => s.slot === 'tester')
  if (needsTestEvidence && !items.length) {
    issues.push({ code: 'CLAUSES_MISSING', message: '缺少验收条款，请补充需求并重新确认' })
  } else if (needsTestEvidence) {
    for (const c of items) {
      if (!evidence[c.id]?.trim()) {
        issues.push({ code: 'EVIDENCE_MISSING', message: `缺少 ${c.id} 的实测证据`, clauseId: c.id })
      }
    }
  }
  const gaps = reviewFindings(run).filter(f => f.verdict !== 'supported')
  for (const g of gaps) {
    if (!resolutions[g.id]?.trim()) {
      issues.push({ code: 'RESOLUTION_MISSING', message: `缺少 ${g.id} 的人工裁定依据`, clauseId: g.id })
    }
  }

  if (cloud && hasCoder && (opts.requireTrustedReceipts || opts.trustedReceipts !== undefined)) {
    if (!opts.trustedReceipts) issues.push({ code: 'TRUSTED_RECEIPTS_MISSING', message: '未能读取服务端受约束回执，已阻断验收' })
    else validateTrustedChain(run, current, meta.testerPass, opts.trustedReceipts, issues)
  }
  return { ok: issues.length === 0, issues, testerPass: meta.testerPass, coderPass: meta.coderPass, meta, manualOnly }
}

export function assertAcceptanceValid(run: Run, env: Environment | undefined, opts: AcceptanceValidationOptions) {
  const result = validateDeliveryAndAcceptance(run, env, opts)
  if (!result.ok) throw Error(result.issues[0].message)
  return result
}
