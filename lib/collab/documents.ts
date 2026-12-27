import { decisionCorrections } from './decision-corrections'
import { readQuestions, type Question } from './questions'
import { sha256Hex } from '../orchestration/hash'
import { verifiedACs } from '../cloud/workflow-ac'
import { t } from '../i18n'
import type { Requirement } from '../mygo'
import type { CollabDoc, CollabSession, DocKind } from './types'
import { activeDocument, nodeMessages } from './flow-inputs'
import { parseNodeResult } from './node-output'
import { measuredCases, reportEvidence, type DeliveryRecord } from './delivery-records'

export interface Outcome {
  advice?: { targetId: string, question: string }
  delivery?: DeliveryRecord
  codeRecords?: string
  output?: string
  findings?: ReturnType<typeof parseNodeResult>['findings']
  decisions?: ReturnType<typeof parseNodeResult>['decisions']
  acceptanceLinks?: ReturnType<typeof parseNodeResult>['acceptanceLinks']
  rechecks?: ReturnType<typeof parseNodeResult>['rechecks']
  questions?: Question[]
  summary: string
  replacement?: string
  question?: string
  options?: string[]
  passed?: boolean
  unverifiedItems: string[]
  requirements?: string[]
  corrections?: { id: string, text: string }[]
  acceptance?: string[]
  scope?: string
  modules?: string
  contracts?: string
  rollback?: string
  validation?: string
  mysqlChecks?: string[]
  environment?: string
  results?: string[]
  reports?: string[]
  defects?: string[]
  evidence?: string[]
}

export const mysqlChecks = [
  '禁止 SELECT *，只返回必要字段', '避免无索引全表扫描，核对 EXPLAIN',
  '匹配联合索引最左前缀', '避免索引列上函数、运算或隐式类型转换',
  '避免前导通配符 LIKE', '限制深分页与无界结果集',
  '核查 JOIN 键索引与驱动表规模', '核查排序、分组的临时表与 filesort',
]

interface OutcomePolicy {
  prepare?: (value: Record<string, unknown>) => void
  validate?: (value: Record<string, unknown>, result: Outcome) => boolean | void
}

export function parseOutcome(raw: string, policy?: OutcomePolicy): Outcome {
  const value = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\x60{3}$/, ''))
  if (typeof value?.summary !== 'string' || !value.summary.trim() || !Array.isArray(value.unverifiedItems))
    throw Error('执行结果缺少摘要或未核对项')
  policy?.prepare?.(value)
  const out: Outcome = { summary: value.summary.trim().slice(0, 600), unverifiedItems: [], ...parseNodeResult(value) }
  for (const key of ['replacement', 'question', 'scope', 'modules', 'contracts', 'rollback', 'validation', 'environment'] as const)
    if (typeof value[key] === 'string') out[key] = value[key].trim()
  for (const key of ['options', 'requirements', 'acceptance', 'defects', 'evidence', 'unverifiedItems'] as const)
    if (Array.isArray(value[key])) out[key] = value[key].filter((s: unknown) => typeof s === 'string' && s.trim())
  // Positional arrays must keep empty cells, otherwise every following verdict shifts.
  for (const key of ['results', 'mysqlChecks'] as const)
    if (Array.isArray(value[key])) out[key] = value[key].map((v: unknown) => typeof v === 'string' ? v.trim() : '')
  if (value.questions != null && !(Array.isArray(value.questions) && !value.questions.length))
    out.questions = readQuestions(value.questions)
  if (value.ask !== undefined) {
    const ask = value.ask as Outcome['advice']
    if (!ask || typeof ask.targetId !== 'string' || typeof ask.question !== 'string' ||
      !ask.question.trim() || ask.question.length > 2000 || out.question || out.questions || out.passed)
      throw Error('主动咨询请求无效')
    out.advice = { targetId: ask.targetId, question: ask.question.trim() }
  }
  out.passed = value.passed === true
  if (Array.isArray(value.corrections)) out.corrections = value.corrections.filter((v: Record<string, unknown>) =>
    typeof v?.id === 'string' && /^R\d+$/.test(v.id) && typeof v.text === 'string' && v.text.trim())
  const textOnly = policy?.validate?.(value, out)
  if (!textOnly && !out.unverifiedItems.length && !out.evidence?.length) out.unverifiedItems.push('未提供实测证据')
  return out
}

export function latest(session: CollabSession, kind: DocKind) {
  return session.docs.findLast(d => d.kind === kind)
}

export const cell = (s: string) => s.replaceAll('|', '&#124;').replace(/\r?\n/g, '<br>')
const section = (heading: string, body?: string) => '## ' + heading + '\n\n' + (body || '待核对')
export const table = (headers: string[], rows: string[][]) =>
  [headers, headers.map(() => '---'), ...rows].map(row => '| ' + row.map(cell).join(' | ') + ' |').join('\n')

const sourceConditions = (req: Requirement) => req.acceptance.split(/\r?\n/).filter(line => line.trim())

// The approved document may refine the original conditions. Compare its source,
// never a Bot's wording, to detect edits made in the requirement detail page.
export function sourceChanged(s: CollabSession, req?: Requirement) {
  if (!req) return false
  const doc = latest(s, 'requirement')
  if (!doc) {
    const hash = s.messages.findLast(m => m.sourceAcceptanceHash)?.sourceAcceptanceHash ?? s.workflowSnapshot?.acceptanceHash
    return !!hash && hash !== sha256Hex(req.acceptance)
  }
  if (doc.sourceAcceptanceHash) return doc.sourceAcceptanceHash !== sha256Hex(req.acceptance)
  // Legacy documents have no source binding. Reconfirm ambiguous refinements once.
  return JSON.stringify(doc.acceptance ?? []) !== JSON.stringify(sourceConditions(req))
}

function baseline(s: CollabSession, req: Requirement, o: Outcome) {
  const before = latest(s, 'requirement')
  const records = before?.baseline?.map(row => ({ ...row })) ?? [{ text: req.title, origin: '需求原文', revisedBy: '' }]
  const add = (text: string, origin: string) => {
    records.push({ text, origin, revisedBy: '' })
    return 'R' + records.length
  }
  for (const fix of decisionCorrections(s, before, o)) {
    const row = records[Number(fix.id.slice(1)) - 1]
    if (row && !row.revisedBy && row.text !== fix.text) row.revisedBy = add(fix.text, '修正 ' + fix.id)
  }
  for (const item of o.requirements ?? []) if (!records.some(r => r.text === item)) add(item, '需求澄清')
  const original = sourceConditions(req)
  const proposed = o.acceptance ?? []
  // A stale response can still contain the entire previous list, including deleted rows.
  const acceptance = sourceChanged(s, req)
    ? [...original, ...proposed.filter(line => !original.includes(line) && !before?.acceptance?.includes(line))]
    : proposed.length ? proposed : before?.acceptance ?? original
  const relevant = s.workflowSnapshot ? nodeMessages(s) : s.messages
  const decisions = relevant.filter(m => m.type === 'human' && !m.consultationId && !m.intervention).map(m => '- ' + cell(m.text))
  const pending = o.questions?.map(q => '- ' + cell(q.id + ' · ' + q.question)) ?? [o.question]
  return { baseline: records, sourceAcceptanceHash: sha256Hex(req.acceptance), acceptance, markdown: [
    section('背景与目标', req.background || req.title), section('范围与非目标', o.scope || req.scope),
    section('原始基线需求', table(['编号', '原话', '来源', '修正追踪'], records.map((row, i) =>
      ['R' + (i + 1), row.text, row.origin, row.revisedBy ? '已被 ' + row.revisedBy + ' 修正' : '有效']))),
    section('验收标准', table(['编号', '验收条件'], acceptance.map((text, i) => ['AC' + (i + 1), text]))),
    section('未决问题与确认记录', [...decisions, ...pending].filter(Boolean).join('\n') || '暂无记录'),
  ].join('\n\n') }
}

// The bridge supplies these passed test names separately from model output.
// A package result or the model's own evidence cannot attest to a particular AC.
export function passedCases(reports: string[]) {
  const cases = new Map<string, string>()
  for (const report of reports) for (const line of report.split(/\r?\n/)) {
    for (const id of verifiedACs(line) ?? []) cases.set(id, id)
    const go = line.match(/^.+ · 通过 (Test.*)$/)?.[1]
    const node = line.match(/^(?:[^·\n]+ · )?ok \d+ - (.+)$/)?.[1]
    if (node && /#\s*(skip|todo)\b/i.test(node)) continue
    for (const name of go?.split(', ') ?? (node ? [node] : [])) {
      const id = name.match(/^(?:Test)?\[?(AC[1-9]\d*(?:V[1-9]\d*)?)\]?(?=$|[\s_:/-]|[A-Z])/u)?.[1]
      if (id) cases.set(id, name)
    }
  }
  return cases
}

export function acceptanceTags(s: CollabSession, req: Requirement) {
  const history = s.docs.filter(d => d.kind === 'requirement')
  const original = sourceConditions(req)
  if (!history.length) {
    let previous = ''
    let version = 0
    for (const { sourceAcceptanceHash } of s.messages) {
      if (!sourceAcceptanceHash || sourceAcceptanceHash === previous) continue
      previous = sourceAcceptanceHash
      version++
    }
    if (version > 1) return original.map((_, i) => 'AC' + (i + 1) + 'V' + version)
  }
  const current = history.at(-1)?.acceptance ?? original
  return current.map((_, i) => {
    let previous: string | undefined = original[i]
    let version = 0
    for (const doc of history) {
      const condition = doc.acceptance?.[i]
      if (condition !== previous) version = doc.version
      previous = condition
    }
    return 'AC' + (i + 1) + (version ? 'V' + version : '')
  })
}

export function reportInputsChanged(s: CollabSession, req?: Requirement) {
  const report = latest(s, 'report')
  return !report || activeDocument(s, 'report') !== report || sourceChanged(s, req) || report.requirementDocId !== latest(s, 'requirement')?.id ||
    report.planDocId !== latest(s, 'plan')?.id ||
    (req !== undefined && report.requirementRevision !== req.revision)
}

export function needsRetest(s: CollabSession, req?: Requirement) {
  return s.stages.some(stage => stage.slot === 'tester') &&
    (!!latest(s, 'report')?.retestRequired || reportInputsChanged(s, req))
}

export function updatePlan(s: CollabSession, req: Requirement, actorId: number, o: Outcome) {
  const previous = latest(s, 'plan')!
  const next = publish(s, req, actorId, 'plan', o)
  const sections = previous.markdown.split(/\n\n(?=## )/)
  const changes = [
    o.scope, o.modules, o.contracts, o.mysqlChecks?.some(Boolean), o.rollback, o.validation,
  ]
  const headings = ['改动边界', '涉及模块与文件路径', '数据结构与接口契约变更', 'MySQL 慢查询红线', '风险与回滚策略', '验证计划']
  const added = next.markdown.split(/\n\n(?=## )/)
  for (const [i, heading] of headings.entries()) {
    if (!changes[i]) continue
    const matches = (part: string) => part.startsWith('## ' + heading + '\n')
    const replacement = added.find(matches)
    if (!replacement) continue
    const index = sections.findIndex(matches)
    if (index >= 0) sections[index] = replacement
    else sections.splice(sections.findIndex(part => part.startsWith('## 风险与回滚策略\n')), 0, replacement)
  }
  if (o.codeRecords) {
    const index = sections.findIndex(part => part.startsWith('## 任务与场景记录\n'))
    const records = section('任务与场景记录', o.codeRecords)
    if (index < 0) sections.push(records)
    else sections[index] = records
  }
  next.markdown = sections.join('\n\n')
  if (next.markdown !== previous.markdown) return next
}

export function publish(s: CollabSession, req: Requirement, actorId: number, kind: DocKind, o: Outcome): CollabDoc {
  const previous = latest(s, kind)
  const title = kind === 'requirement' ? t('需求页') : kind === 'plan' ? t('实施方案') : t('验收报告')
  const meta = { id: crypto.randomUUID(), kind, title, actorId, version: (previous?.version ?? 0) + 1,
    summary: o.summary, createdAt: new Date().toISOString() }
  if (kind === 'requirement') return { ...meta, ...baseline(s, req, o) }
  if (sourceChanged(s, req) || activeDocument(s, 'requirement') !== latest(s, 'requirement'))
    throw Error('原验收标准已变化，请重新澄清需求')
  const ac = latest(s, 'requirement')?.acceptance ?? sourceConditions(req)
  const mysql = /mysql/i.test([req.title, req.background, req.scope, req.implementation, o.contracts, o.modules,
    latest(s, 'requirement')?.markdown, previous?.markdown].join(' ')) || !!o.mysqlChecks?.length
  const tags = acceptanceTags(s, req)
  const cases = o.delivery ? measuredCases(o.delivery, tags) : passedCases(o.reports ?? [])
  const missing: string[] = []
  const rows = ac.map((item, i) => {
    const id = 'AC' + (i + 1)
    const test = cases.get(tags[i])
    const result = o.results?.[i]
    if (test && result && /^(?:通过|已通过|成功|pass(?:ed)?|ok)(?:$|[，。.\s])/i.test(result))
      return [id, item, '通过 · ' + test]
    missing.push(id + ' 未实测')
    return [id, item, '未实测']
  })
  if (kind === 'report') {
    if (!ac.length) missing.push('未提供验收标准')
    o.unverifiedItems = [...new Set([...o.unverifiedItems, ...missing])]
    if (missing.length && (o.results?.length || /(?:通过|成功|verified|passed|success)/i.test(o.summary)))
      meta.summary = o.summary = '已核对 ' + rows.filter(row => row[2] !== '未实测').length + ' 项，仍有验收条件待实测。'
  }
  const markdown = kind === 'plan' ? [
    section('改动边界', o.scope || req.scope), section('涉及模块与文件路径', o.modules),
    section('数据结构与接口契约变更', o.contracts),
    mysql && section('MySQL 慢查询红线', table(['核查项', '结论'], mysqlChecks.map((rule, i) => [rule, o.mysqlChecks?.[i] || '未核对']))),
    section('风险与回滚策略', o.rollback), section('验证计划', o.validation),
    o.codeRecords && section('任务与场景记录', o.codeRecords),
  ] : [
    section('验证环境与版本', o.environment),
    section('逐条验收', table(['编号', '验收条件', '实测结论'], rows)),
    section('缺陷清单', o.defects?.map((d, i) => '- D' + (i + 1) + ' ' + d).join('\n') || '未报告缺陷'),
    o.codeRecords && section('任务与场景记录', o.codeRecords),
    section('实机截图与命令证据索引', [...o.evidence ?? [], ...o.delivery ? reportEvidence(o.delivery) : []]
      .map(item => '- ' + cell(item)).join('\n')),
    section('未核对项', o.unverifiedItems.join('\n') || '本轮无跳过项'),
  ]
  const basis = kind === 'report' ? { requirementDocId: latest(s, 'requirement')?.id,
    planDocId: latest(s, 'plan')?.id, requirementRevision: req.revision } : {}
  return { ...meta, ...basis, markdown: markdown.filter(Boolean).join('\n\n') }
}
