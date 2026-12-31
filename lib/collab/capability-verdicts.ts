import { capabilityVerdicts } from '../orchestration/acceptance-capabilities'
import type { DeliveryRecord } from './delivery-records'
import { VerificationBlock } from './verification-block'

// Never deserialize this side channel. Replay re-reads the service, and
// validated records only apply to the authenticated delivery they describe.
const verified = new WeakMap<DeliveryRecord['checks'], { basis: string, tags: string[] }>()

export function independentCases(record: DeliveryRecord) {
  const result = verified.get(record.checks)
  if (!result || result.basis !== JSON.stringify(record.checks)) return []
  return result.tags
}

export async function refreshCapabilityVerdicts(teamId: number, requirementId: number, sessionId: string,
  record: DeliveryRecord, tags: string[], signal: AbortSignal) {
  verified.delete(record.checks)
  signal.throwIfAborted()
  const key = 'req:' + requirementId
  const { fetchCloudTrustedReceipts } = await import('../cloud/workflow-receipts')
  const receipts = await fetchCloudTrustedReceipts(teamId, key)
  signal.throwIfAborted()
  const freeze = receipts.findLast(r => r.eventKind === 'freeze' && r.teamId === teamId && r.recordKey === key &&
    r.requirementId === requirementId && r.deliverySession === sessionId)
  if (!freeze) throw Error('当前服务不支持独立验收，请核对服务版本和交付会话')
  const statuses = capabilityVerdicts(freeze, receipts)
  if (!statuses) throw Error('当前服务不支持独立验收，请核对服务版本和交付会话')
  for (const [tag, status] of statuses) {
    if (!tags.includes(tag)) throw Error('独立验收编号已变化，请重新核验')
    if (status === 'failed') throw new VerificationBlock('failed', tag + ' 独立验证失败，请修复后复测')
    if (status !== 'passed') throw Error(tag + ' 缺少当前构建的独立验证回执，请核对后重试')
    const ids = freeze.capabilityChecks!.find(item => item.tag === tag)!.checks
    const matched = receipts.filter(r => r.id && ids.includes(r.id))
    if (!matched.length || matched.length !== record.checks.length ||
      new Set(record.checks.map(c => c.artifact)).size !== record.checks.length || record.checks.some(check =>
      check.status !== 'passed' || !matched.some(r => check.artifact === r.artifact && check.base === r.baseCommit &&
        check.digest === r.digest && check.revision === r.handoffRevision))) throw Error('独立验证回执与本轮交付不一致')
  }
  if (statuses.size) verified.set(record.checks, { basis: JSON.stringify(record.checks), tags: [...statuses.keys()] })
}
