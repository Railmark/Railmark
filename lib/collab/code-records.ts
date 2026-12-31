import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { table } from './documents'
import type { DeliveryRecord, DeliveryTask } from './delivery-records'
import { independentCases } from './capability-verdicts'

function rows(value: unknown) {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.length || value.length > 100) throw Error('任务或场景记录格式无效')
  return value as Record<string, unknown>[]
}

function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 1200 || detectMachineLeakReason(value))
    throw Error('任务或场景内容无效')
  return value.trim()
}

function list(value: unknown) {
  if (!Array.isArray(value) || value.length > 100) throw Error('任务依赖或验收编号无效')
  const items = value.map(text)
  if (new Set(items).size !== items.length) throw Error('任务依赖或验收编号重复')
  return items
}

export function safeCell(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('\\', '&#92;').replaceAll('[', '&#91;').replaceAll(']', '&#93;')
    .replaceAll('`', '&#96;').replace(/\r\n?|\n/g, '<br>')
}

function tasks(value: unknown, tags: string[], count?: number, tracked?: DeliveryTask[]) {
  const dependenciesByTask = new Map<string, string[]>()
  const covered = new Set<string>()
  const records = rows(value).map(row => {
    const id = text(row.id)
    if (!/^T[1-9]\d*$/.test(id) || dependenciesByTask.has(id)) throw Error('任务编号无效或重复')
    const dependencies = list(row.dependsOn)
    dependenciesByTask.set(id, dependencies)
    const criteria = list(row.tags)
    if (!criteria.length || criteria.some(tag => !tags.includes(tag))) throw Error('任务须使用当前版本的验收编号')
    criteria.forEach(tag => covered.add(tag))
    const targets = row.targets === undefined ? Array.from({ length: count ?? 0 }, (_, i) => i + 1)
      : list(row.targets).map(target => Number(target))
    if (row.targets !== undefined && (!targets.length || targets.some(id => !Number.isSafeInteger(id) || id < 1 || id > (count ?? 0)) ||
      new Set(targets).size !== targets.length)) throw Error('任务引用了未绑定的仓库')
    tracked?.push({ id, text: text(row.text), tags: criteria, dependsOn: dependencies, targets })
    return [id, text(row.text), criteria.join('、'), dependencies.join('、') || '无'].map(safeCell)
  })
  const checked = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string) {
    if (checked.has(id)) return
    if (visiting.has(id)) throw Error('任务存在循环依赖')
    const dependencies = dependenciesByTask.get(id)
    if (!dependencies) throw Error('任务引用了未知依赖')
    visiting.add(id)
    dependencies.forEach(visit)
    visiting.delete(id)
    checked.add(id)
  }
  dependenciesByTask.forEach((_, id) => visit(id))
  return { records, covered }
}

function probes(value: unknown, tags: string[], verified: Set<string>) {
  const seen = new Set<string>()
  const records = rows(value).map(row => {
    const tag = text(row.tag)
    if (!tags.includes(tag)) throw Error('场景须使用当前版本的验收编号')
    const scenario = text(row.scenario)
    const input = text(row.input)
    const expected = text(row.expected)
    const key = JSON.stringify([tag, scenario, input])
    if (seen.has(key)) throw Error('同一验收场景重复')
    seen.add(key)
    const actual = text(row.actual)
    if (actual !== '未实测' && !verified.has(tag)) throw Error('场景缺少对应的验证器实测证据，请填写未实测')
    return [tag, scenario, input, expected, actual].map(safeCell)
  })
  return records
}

export function codeRecords(value: Record<string, unknown>, tags: string[], verified: Set<string>, slot: string, pending: string[],
  count?: number, tracked?: DeliveryTask[], receipt?: DeliveryRecord) {
  const { records: work, covered } = tasks(value.tasks, tags, count, tracked)
  const scenarios = probes(value.probes, tags, verified)
  if (receipt) {
    for (const row of scenarios) {
      const tag = row[0]
      const matches = scenarios.filter(item => item[0] === tag)
      const evidence = receipt.checks.flatMap(check => (check.runs ?? []).flatMap((run, index) =>
        run.status === 'passed' && run.exitCode === 0 && run.passed?.includes(tag) ? ['#' + check.target + '.' + (index + 1)] : []))
      if (independentCases(receipt).includes(tag)) evidence.push('独立验证器 ' + tag)
      if (!verified.has(tag) || matches.length !== 1 || !evidence.length) {
        row[4] = '未实测'
        row.push('待核对')
        if (matches.length > 1) pending.push(tag + ' 多个场景共用验收编号，需逐一核对证据')
      } else row.push('通过 · ' + evidence.join('、'))
    }
  }
  for (const tag of tags) {
    if ((slot === 'architect' || work.length) && !covered.has(tag)) pending.push(tag + ' 待拆分任务')
    if ((slot === 'tester' || scenarios.length) && !scenarios.some(row => row[0] === tag)) pending.push(tag + ' 待补充验收场景')
  }
  return [
    work.length && table(['任务', '模型建议', '验收编号', '前置任务'], work),
    scenarios.length && table(['验收编号', '场景', '输入', '预期', '模型描述（仅供核对）', ...(receipt ? ['实测依据'] : [])], scenarios),
  ].filter(Boolean).join('\n\n')
}
