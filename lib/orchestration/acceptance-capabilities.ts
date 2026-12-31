import type { TrustedReceipt } from './acceptance-rules'

export type CapabilityVerdict = 'passed' | 'failed' | 'inconclusive'

// Claims are projections of authenticated workflow_current_receipts, never
// accepted from a model, an imported workflow or editable report text.
export function capabilityVerdicts(freeze: TrustedReceipt, chain: readonly TrustedReceipt[]) {
  const summary = freeze.capabilityChecks
  if (summary === undefined) return // legacy server
  if (!Array.isArray(summary)) throw Error('独立验证回执格式无效')
  const verdicts = new Map<string, CapabilityVerdict>()
  const validChecks = chain.filter(r => r.eventKind === 'verify_receipt' && r.teamId === freeze.teamId &&
    r.recordKey === freeze.recordKey && r.requirementId === freeze.requirementId && r.runId === freeze.runId &&
    r.confirmEventId === freeze.confirmEventId && r.signedSourceHash === freeze.signedSourceHash &&
    r.transportHash === freeze.transportHash && r.handoffRevision === freeze.handoffRevision &&
    r.id && r.id > (freeze.id ?? 0))
  for (const item of summary) {
    if (!item || typeof item.tag !== 'string' || !/^AC[1-9]\d{0,5}(?:V[1-9]\d{0,5})?$/.test(item.tag) ||
      verdicts.has(item.tag) || !['passed', 'failed', 'inconclusive'].includes(item.status) ||
      !Array.isArray(item.checks) || item.checks.some((id: number) => !Number.isSafeInteger(id) || id <= 0) ||
      item.checks.length !== new Set(item.checks).size) throw Error('独立验证回执格式无效')
    if (item.status === 'passed') {
      const matched = validChecks.filter(r => item.checks.includes(r.id!))
      if (!matched.length || matched.length !== item.checks.length ||
        new Set(matched.map(r => JSON.stringify([r.epoch, r.stepId, r.round]))).size !== 1 ||
        matched.some(r => r.status !== 'passed' || !r.artifact || !r.digest || !r.baseCommit ||
          validChecks.some(other => other.projectId === r.projectId && other.groupName === r.groupName &&
            other.branch === r.branch && other.id! > r.id!))) throw Error('独立验证回执与交付目标不一致')
    }
    verdicts.set(item.tag, item.status)
  }
  return verdicts
}
