import type { Verification } from '../mygo-automation'
import { verificationDetails } from '../collab/verification-details'
import { sanitizeCloudVerificationReport, sanitizeSafeToken } from './workflow-record-sanitize'
import type { CloudVerificationDTO, CloudVerificationSummary } from './workflow-record-types'

export function readVerificationSummary(prior: CloudVerificationSummary, status: CloudVerificationDTO['status']): CloudVerificationSummary {
  const invalid = () => { throw Error('验证回执结构无效，已保留原始记录') }
  if (!prior || prior.status !== status || typeof prior.redacted !== 'boolean') return invalid()
  const out: CloudVerificationSummary = { status, redacted: prior.redacted }
  for (const key of ['passedCount','failedCount'] as const) {
    const value = prior[key]
    if (value !== undefined) {
      if (!Number.isSafeInteger(value) || value < 0) return invalid()
      out[key] = value
    }
  }
  if (prior.reason !== undefined) {
    if (sanitizeSafeToken(prior.reason) !== prior.reason) return invalid()
    out.reason = prior.reason
  }
  if (prior.cases !== undefined) {
    if (!Array.isArray(prior.cases)) return invalid()
    out.cases = prior.cases.map(c => {
      if (!c || typeof c.title !== 'string' || sanitizeSafeToken(c.title, 256) !== c.title ||
          typeof c.passed !== 'boolean' || (c.id !== undefined && sanitizeSafeToken(c.id) !== c.id)) return invalid()
      return { title: c.title, passed: c.passed, ...(c.id !== undefined ? { id: c.id } : {}) }
    })
  }
  if (status === 'passed' && ((out.failedCount ?? 0) > 0 || out.cases?.some(c => !c.passed))) return invalid()
  return out
}

export function verificationDTO(check: Verification): CloudVerificationDTO {
  const status = check.status === 'passed' || check.status === 'failed' ? check.status : 'manual'
  const clean = sanitizeCloudVerificationReport(check.report, status)
  const prior = (check as Partial<CloudVerificationDTO>).structured
  // The generated report is parsed again at the final RPC boundary. Preserve
  // the original omission reason, not arbitrary fields supplied alongside it.
  if (prior && prior.redacted && clean.report === check.report) {
    const verified = readVerificationSummary(prior, status)
    if (verified.reason && /^(credential|host_path|diff_or_patch|stack_trace|source_code|local_metadata|raw_cli_output|structured_tap_only|raw_log_omitted)$/.test(verified.reason)) {
      clean.structured.redacted = true
      clean.structured.reason = verified.reason
    }
  }
  if (status === 'passed' && ((clean.structured.failedCount ?? 0) > 0 || clean.structured.cases?.some(c => !c.passed)))
    throw Error('通过状态与验证用例不一致，已阻止上传')
  return { artifact: sanitizeSafeToken(check.artifact), digest: sanitizeSafeToken(check.digest), base: sanitizeSafeToken(check.base),
    status, report: clean.report, diff: '', structured: clean.structured, ...verificationDetails(check) }
}
