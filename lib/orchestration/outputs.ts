import type { Step } from './plan'
import type { Entry, Run } from './run'

const kinds = {
  clarifier: 'questions', spec_reviewer: 'review', architect: 'tasks', coder: 'changes',
  contract: 'contract', sql_review: 'data_review', tester: 'tests', sre: 'risks',
  custom: 'advice', review: 'acceptance', freeze: 'decision',
}
export interface Output {
  kind: string
  producer: string
  round: number
  revision?: number
  contracts?: Record<string, string>
  items: { id: string, text: string }[]
}

export function outputFor(step: Step, entry: Entry, revision?: number): Output {
  const items = entry.evidence ? Object.entries(entry.evidence).map(([id, text]) => ({ id, text })) :
    entry.findings?.length ? entry.findings.map(f => ({ id: f.id, text: f.verdict + ' · ' + f.reason })) :
      [{ id: step.id, text: entry.text }]
  if (entry.contracts) items.unshift({ id: step.id, text: entry.text })
  return { contracts: entry.contracts, kind: kinds[step.slot], producer: step.id, round: entry.round, revision, items }
}

// A rejection invalidates every downstream output, without erasing the audit trail.
export function activeOutputs(run: Run, step?: Step) {
  const active = new Map<string, Entry>()
  for (const e of run.log) {
    if (e.kind === 'reject') {
      const index = run.plan.steps.findIndex(s => s.id === e.step.rejectTo)
      for (const s of run.plan.steps.slice(Math.max(0, index))) active.delete(s.id)
    } else if (['pass', 'proposal', 'freeze'].includes(e.kind)) active.set(e.step.id, e)
  }
  return [...active.values()].filter(e => !step?.wave || step.wave !== e.step.wave)
}

export function contractOf(run: Run) {
  return activeOutputs(run).findLast(e => e.step.slot === 'contract')?.text
}

export function parseContract(text: string) {
  const fields = new Map<string, string>()
  for (const row of text.split('\n').filter(s => s.trim())) {
    const match = /^\s*([\w.-]+)\s*:\s*([^:]+)$/.exec(row)
    if (!match || !match[2].trim() || fields.has(match[1])) throw Error('契约每行填一个字段名和类型，如 page:number，不允许重名')
    fields.set(match[1], match[2].trim())
  }
  if (!fields.size) throw Error('请确认跨仓共享字段')
  return fields
}

export function compareContract(shared: string, actual: string) {
  const fields = parseContract(actual)
  for (const [field, type] of parseContract(shared)) {
    if (fields.get(field) !== type) throw Error('跨仓字段缺失或类型不一致 · ' + field + ':' + type)
  }
}

// Compile explicit data dependencies separately from execution order.
// Canvas edges supply defaults. A template declares its input slots here.
const sources: Partial<Record<Step['slot'], Step['slot'][]>> = {
  spec_reviewer: ['clarifier'], freeze: ['spec_reviewer', 'clarifier'], architect: ['freeze'],
  sre: ['architect'], sql_review: ['architect'], contract: ['architect'],
  coder: ['architect', 'sre', 'contract', 'sql_review'], tester: ['coder', 'contract'], review: ['tester'],
}
export function connect(steps: Step[]) {
  for (const [i, step] of steps.entries()) {
    const prior = steps.slice(0, i).filter(s => !step.wave || s.wave !== step.wave)
    const defaults = step.inputs ?? prior.filter(s => sources[step.slot]?.includes(s.slot)).map(s => s.id)
    const required = prior.filter(s => (step.slot === 'coder' && s.slot === 'contract') ||
      (step.slot === 'tester' && ['coder', 'contract'].includes(s.slot)) ||
      (step.slot === 'review' && s.slot === 'tester')).map(s => s.id)
    step.inputs = [...new Set([...defaults, ...required])]
    if (step.inputs.some(id => !prior.some(s => s.id === id))) throw Error(step.label + ' 引用了不可用的上游产物')
  }
}

export function inputsFor(run: Run, step: Step) {
  const active = activeOutputs(run, step)
  const ids = step.inputs ?? active.filter(e => sources[step.slot]?.includes(e.step.slot)).map(e => e.step.id)
  return ids.map(id => {
    const e = active.find(e => e.step.id === id)
    if (!e) throw Error('缺少工作流指定产物 · ' + id)
    return e.output ?? outputFor(e.step, e, run.revision)
  })
}

export function feedbackFor(run: Run, step: Step) {
  const previous = run.log.findLast(e => e.kind === 'reject' ||
    (e.step.id === step.id && ['pass', 'proposal'].includes(e.kind)))
  return previous?.kind === 'reject' && previous.step.rejectTo === step.id ? previous.text : undefined
}

export function requiredOutputs(step: Step, ids: string[]) {
  switch (step.slot) {
    case 'clarifier': return ['已知事实', '待决策问题', '验收建议']
    case 'spec_reviewer': return ['遗漏与冲突', '新增范围', '评审结论']
    case 'architect': return ids.length ? ids : ['任务', '依赖']
    case 'sre': return ['风险', '监控', '回滚']
    case 'sql_review': return ['数据范围', '锁与索引', '回滚']
    default: return undefined
  }
}
