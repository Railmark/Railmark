import type { Checkpoint } from '../orchestration/checkpoint'
import { detectMachineLeakReason } from './workflow-record-sanitize'
import { readVerificationSummary } from './workflow-verification-dto'
import type { CloudVerificationDTO, CloudWorkflowRecordDTO } from './workflow-record-types'

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a) as (keyof typeof a)[]
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]))
}

function immutableText(value: string) {
  if (detectMachineLeakReason(value)) throw Error('历史回执含不可共享的原始内容，不能改写或再次上传')
  return value
}
function retainCheck(next: CloudVerificationDTO, old: CloudVerificationDTO) {
  next.report = immutableText(old.report)
  if (old.structured) next.structured = readVerificationSummary(old.structured, old.status)
  else delete next.structured
}

// Only authoritative reads from this backend can supply a baseline. Never
// spread an old JSON object into a new request, even when it came from the DB.
export function restoreCloudReceipts(record: Checkpoint, dto: CloudWorkflowRecordDTO, baselineBody?: string) {
  if (!baselineBody) return dto
  const base = JSON.parse(baselineBody) as CloudWorkflowRecordDTO
  if (base.schemaVersion !== 1) return dto
  const oldRuns = new Map([base.run, ...(base.previous ?? [])].filter(r => r?.runId).map(r => [r!.runId, r!]))
  for (const [index, next] of [dto.run, ...(dto.previous ?? [])].entries()) {
    const old = next?.runId && oldRuns.get(next.runId)
    const input = index === 0 ? record.run : record.previous?.[index-1]
    if (!next || !old || !input) continue
    for (const [i,e] of old.log.entries()) {
      const fresh = next.log[i]
      if (!fresh || !equal(e, input.log[i])) continue
      if (['draft','proposal','error'].includes(e.kind) && !equal(fresh,e)) {
        throw Error('旧机器草稿含无法验证来源的原文，不能改写或再次上传；原记录保持不变。')
      }
      fresh.text = immutableText(e.text)
      if (e.check && fresh.check) retainCheck(fresh.check, e.check)
      if (e.product && fresh.product) {
        fresh.product.result.summary = immutableText(e.product.result.summary)
        if (e.product.check && fresh.product.check) retainCheck(fresh.product.check, e.product.check)
      }
      fresh.output?.items.forEach((item,j) => { item.text = immutableText(e.output!.items[j].text) })
      fresh.findings?.forEach((finding,j) => { finding.reason = immutableText(e.findings![j].reason) })
    }
  }
  return dto
}
