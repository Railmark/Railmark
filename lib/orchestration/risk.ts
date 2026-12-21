import type { Context, Policy } from './plan'
import type { Message } from '../i18n'

export function assess(req: Context['requirement']) {
  const text = [req.title, req.scope, req.background, req.implementation, req.acceptance, req.direction, ...req.labels ?? []].join(' ')
  const reasons: Message[] = []
  const multi = (req.projects?.length ?? 0) > 1
  const data = /数据库|迁移|历史数据|删表|回填|\b(sql|ddl)\b/i.test(text)
  const money = /资金|退款|支付|结算|账单|扣款|计提|核销|提现|(?<![A-Za-z0-9])refunds?(?![A-Za-z0-9])/i.test(text)
  const sensitive = /权限|隐私|密钥|鉴权|不可逆|脱敏/.test(text)
  const contract = multi || /接口|跨端|跨系统|契约|联调|\bapi\b/i.test(text)
  if (money) reasons.push('资金相关')
  if (sensitive) reasons.push('敏感操作')
  if (data) reasons.push('数据变更')
  if (contract) reasons.push(multi ? '多个交付目标' : '接口联动')
  const level = money || sensitive || data ? 4 : contract || req.priority === 'urgent' ? 3 :
    /文案|错别字|拼写/.test(text) ? 1 : 2
  if (!reasons.length) reasons.push(level === 1 ? '文案调整' : level === 3 ? '紧急需求' : '常规变更')
  const policy: Policy = { workflow: level > 2 ? 'full' : 'light', experts: [], parallel: true }
  if (contract) policy.experts!.push('contract')
  if (data || money) policy.experts!.push('sql_review')
  if (level === 2) policy.experts!.push('sre')
  return { level, reasons, multi, policy }
}

export const conditions = {
  always: '始终执行', high: 'L3 或 L4', critical: '仅 L4', multi: '多个交付目标', single: '单目标或未绑定',
} as const
export function matches(condition: string | undefined, risk: ReturnType<typeof assess>) {
  switch (condition) {
    case undefined: case 'always': return true
    case 'high': return risk.level >= 3
    case 'critical': return risk.level === 4
    case 'multi': return risk.multi
    case 'single': return !risk.multi
    default: throw Error('未知的分支条件')
  }
}
