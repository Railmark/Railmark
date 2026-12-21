import { requiredOutputs, compareContract, contractOf, feedbackFor, inputsFor, outputFor, parseContract, type Output } from './outputs'
import { assignedRun, deliveryId, targetOf, type Target } from './delivery'
import { candidates, validateApproval } from './registry'
import { composeBotEffectivePrompt } from '../cloud/bot-skills-catalog'
import type { TeamActor } from '../cloud/types'
import { latestHandoff } from '../planning/handoff'
import type { Handoff } from '../planning/types'
import { catalog, type experts } from './catalog'
import type { Finding, Verification } from '../mygo-automation'
import { products, checkMatches, requireChecks, requireRepair, type Product } from './delivery'
import type { Plan, Step } from './plan'

export interface Environment {
  snapshot: string
  history: Handoff[]
  actors: TeamActor[]
  userId?: string
  cloud: boolean
  projects?: Target[]
}
export type Expert = keyof typeof experts | 'sre'
export interface Entry {
  output?: Output
  contracts?: Record<string, string>
  approvedBy?: number
  product?: Product
  check?: Verification
  findings?: Finding[]
  resolutions?: Record<string, string>
  expert?: Expert
  provider?: string
  model?: string
  step: Step
  round: number
  at: string
  kind: 'transfer' | 'proposal' | 'edit' | 'verify' | 'draft' | 'pass' | 'reject' | 'freeze' | 'error'
  by: string
  text: string
  evidence?: Record<string, string>
  operatorId?: number
}
export interface Run {
  plan: Plan
  snapshot: string
  cursor: number
  log: Entry[]
  revision?: number
}
export function start(plan: Plan, snapshot: string): Run {
  return { plan, snapshot, cursor: 0, log: [] }
}

export function clauses(snapshot: string) {
  const source = JSON.parse(snapshot) as { acceptance: string, children: { id: number, acceptance: string }[] }
  return [source, ...source.children].flatMap(item => item.acceptance.split('\n')
    .map(s => s.trim()).filter(Boolean)
    .map((text, i) => ({ id: ('id' in item ? item.id + '-' : '') + 'AC' + (i + 1), text })))
}

function signature(run: Run, env: Environment) {
  const last = latestHandoff(env.history, run.plan.requirementId)
  const signed = last && env.history.findLast(h => h.requirementId === last.requirementId &&
    h.revision === last.revision && h.action === 'confirm')
  if (!last || !signed || !['confirmed', 'continued'].includes(last.status) ||
    last.snapshot !== run.snapshot || signed.snapshot !== run.snapshot ||
    signed.status !== 'confirmed' || signed.questions.some(q => q.required &&
      (q.needsRevision || q.answerState !== 'confirmed' || !q.answer?.trim() || q.answerActorId !== signed.actorId)) ||
    signed.actorId !== signed.productActorId || !env.actors.some(a => a.teamId === run.plan.teamId &&
      a.id === signed.actorId && a.kind === 'human' && a.enabled))
    throw Error('请先在需求交接中由产品确认当前版本')
  return signed
}

function current(run: Run, env: Environment) {
  const step = run.plan.steps[run.cursor]
  if (!step) throw Error('编排已完成')
  if (run.snapshot !== env.snapshot) throw Error('需求内容已变化，请重新开始')
  if (run.revision !== undefined && signature(run, env).revision !== run.revision)
    throw Error('确认版本已更新，请重新开始')
  if (typeof run.plan.workflow === 'number' && !run.plan.explicitReturns) throw Error('旧画布未记录退回连线，请重新开始编排')
  if (step.slot !== 'freeze' && run.plan.pool && (!step.actorId || !run.plan.pool.includes(step.actorId)))
    throw Error('执行成员不在候选池中，请重新分配')
  const actor = env.actors.find(a => a.teamId === run.plan.teamId && a.id === step.actorId && a.enabled)
  if (run.plan.targets && env.projects && run.plan.steps.some(s => s.slot === 'coder')) {
    const keys = (items: Target[]) => items.map(t => JSON.stringify(targetOf(t))).sort().join()
    if (keys(run.plan.targets) !== keys(env.projects)) throw Error('交付目标或分支已变化，请重新编排')
  }
  if (step.actorId != null && (!actor || !candidates([actor], step).length)) throw Error('节点成员已失效，请重新编排')
  if (step.slot === 'review' && actor?.kind !== 'human') throw Error('验收需要人工确认')
  const operator = env.actors.find(a => a.teamId === run.plan.teamId && a.enabled && a.kind === 'human' &&
    (env.cloud ? !!env.userId && a.userId === env.userId : a.role === 'owner'))
  if (env.cloud && (!operator || (actor?.kind === 'human' && operator.id !== actor.id && operator.id !== step.approverId)))
    throw Error('请由指定成员操作')
  const round = 1 + run.log.filter(e => e.step.id === step.id && (e.kind === 'reject' || e.kind === 'pass' || e.kind === 'proposal')).length
  return { step, actor, operator, round }
}

function consult(run: Run, step: Step, round: number, expert: Expert) {
  if (step.slot === expert || step.slot === 'review' || step.slot === 'freeze') throw Error('该节点不能发起此咨询')
  const calls = run.log.filter(e => e.step.id === step.id && e.round === round && e.expert && e.kind === 'draft')
  if (calls.length >= 2 || calls.some(e => e.expert === expert)) throw Error('本轮已咨询该专家或达到两次上限')
}

export function reviewFindings(run: Run): Finding[] {
  // Rerunning a test or asking for a second opinion cannot resolve an open counterexample.
  const findings = new Map<string, Finding>()
  for (const entry of run.log) {
    if (entry.kind === 'freeze' || (entry.kind === 'pass' && entry.step.slot === 'coder')) findings.clear()
    for (const f of entry.findings ?? []) {
      const prior = findings.get(f.id)
      if (!prior || prior.verdict === 'supported' || (prior.verdict === 'unverified' && f.verdict === 'failed'))
        findings.set(f.id, f)
    }
  }
  return [...findings.values()]
}

export function requestFor(run: Run, env: Environment, expert?: Expert) {
  const { step, actor, round } = current(run, env)
  if (actor?.kind === 'human' || step.slot === 'freeze' || step.slot === 'review') throw Error('人工节点无法调用 Bot')
  if (expert) consult(run, step, round, expert)
  const builtin = expert ? catalog[expert] : step.slot === 'custom' ? undefined : catalog[step.slot]
  // A replacement contributes its methods and skills, never the definition of the slot.
  const promptParts = new Set([builtin?.defaultPrompt, expert ? undefined : actor?.botPrompt?.trim()])
  const instructions = composeBotEffectivePrompt([...promptParts].filter(Boolean).join('\n\n'),
    expert ? undefined : actor?.botConfig ?? { builtinSkillIds: builtin?.builtinSkillIds })
  const provider = actor?.botEngine ?? 'codex'
  const signed = run.revision === undefined ? undefined : signature(run, env)
  // Consultations are one level deep. Only the requesting node sees advisory drafts.
  const advice = expert ? undefined : run.log.filter(e => e.step.id === step.id && e.round === round && e.expert && e.kind === 'draft')
    .map(e => ({ expert: e.expert, text: e.text }))
  const deliveries = !expert && step.slot === 'tester' ? Array.from(products(run).values(), p => ({
    project: p.target.projectName, branch: p.target.branch, base: p.result.baseCommit,
    changes: p.result.changes, verification: p.check ?? '未验证',
  })) : undefined
  const inputs = inputsFor(run, step)
  const feedback = feedbackFor(run, step)
  const outputs = expert ? undefined : requiredOutputs(step, clauses(run.snapshot).map(c => c.id))
  return {
    provider, model: actor?.botConfig?.modelOverride ?? '',
    prompt: JSON.stringify({
      requiredOutputs: outputs, intent: deliveries ? 'verify_clauses' : outputs ? 'produce' : 'assist', role: builtin?.label ?? step.label, node: step.label, advice, instructions, deliveries, feedback,
      outputFormat: step.slot === 'contract' && run.plan.targets?.length > 1 ? '仅输出共享字段，每行 字段名:类型' : undefined,
      requirement: JSON.parse(run.snapshot),
      clauses: clauses(run.snapshot), decisions: signed?.questions.filter(q => q.answerState === 'confirmed' && !q.needsRevision).map(q => [q.question, q.answer]), inputs
    }),
  }
}

type Action = { kind: 'freeze' }
  | { kind: 'proposal', text: string, items?: Output['items'] }
  | { kind: 'edit', product: Product, text: string }
  | { kind: 'verify', check: Verification, text: string }
  | { kind: 'draft' | 'error', text: string, expert?: Expert, findings?: Finding[], items?: Output['items'] }
  | { kind: 'reject' | 'pass', text: string, evidence?: Record<string, string>, resolutions?: Record<string, string>, contracts?: Record<string, string>, approvedBy?: number }

export function advance(run: Run, env: Environment, action: Action): Run {
  const view = action.kind === 'edit' ? assignedRun(run, action.product.target) : run
  const { step, actor, operator, round } = current(view, env)
  const by = actor?.displayName ?? step.label
  const entry: Entry = {
    step, by, operatorId: operator?.id, round, at: new Date().toISOString(),
    kind: action.kind, text: action.kind === 'freeze' ? '' : action.text.trim()
  }
  const next = { ...run, log: [...run.log, entry] }
  if (['freeze', 'pass', 'proposal'].includes(action.kind)) {
    inputsFor(run, step)
    entry.output = outputFor(step, entry, run.revision)
  }
  if ((action.kind === 'draft' || action.kind === 'proposal') && action.items?.length) {
    const ids = requiredOutputs(step, clauses(run.snapshot).map(c => c.id))
    if (!ids || ids.length !== action.items.length || action.items.some((v, i) => v.id !== ids[i] || !v.text.trim()))
      throw Error('产物与节点输出定义不匹配')
    entry.output = { ...outputFor(step, entry, run.revision), items: action.items }
  }
  if (action.kind === 'freeze') {
    if (step.slot !== 'freeze') throw Error('当前不是确认节点')
    const signed = signature(run, env)
    next.revision = signed.revision
    entry.by = signed.actorName
    entry.operatorId = signed.actorId
    entry.text = '已确认 v' + signed.revision + ' · ' + signed.summary
    entry.output = outputFor(step, entry, signed.revision)
    next.cursor++
    return next
  }
  if (step.slot === 'freeze' || !entry.text) throw Error('请完成本节点所需的确认或记录')
  if (action.kind === 'proposal') {
    if (step.approverId || (step.slot === 'contract' && run.plan.targets?.length > 1)) throw Error('请先人工批准产物')
    if (!['clarifier', 'spec_reviewer', 'architect', 'sre', 'contract', 'sql_review'].includes(step.slot) ||
      (actor && (actor.kind !== 'bot' || actor.triggerMode !== 'auto'))) throw Error('当前节点需要手动操作')
    entry.provider = actor?.botEngine ?? 'codex'
    entry.model = actor?.botConfig?.modelOverride
    next.cursor++
    return next
  }
  if (action.kind === 'edit') {
    const { target, result } = action.product
    if (run.plan.targets?.length && !run.plan.targets.some(t => deliveryId(t) === deliveryId(target) && t.branch === target.branch))
      throw Error('非当前计划交付目标')
    if (!run.revision || env.cloud || step.slot !== 'coder' || actor?.kind === 'human' || !result.artifact ||
      !result.digest || !result.changes.length || result.branch !== target.branch) throw Error('无效的研发产出')
    entry.product = { target, result }
    entry.provider = actor?.botEngine ?? 'codex'
    entry.model = actor?.botConfig?.modelOverride
    return next
  }
  if (action.kind === 'verify') {
    const p = [...products(run).values()].find(item => item.result.artifact === action.check.artifact)
    if (!p || step.slot !== 'tester' || env.cloud) throw Error('无对应交付的验真结果')
    checkMatches(p, action.check)
    if (p.check?.status === 'failed' && action.check.status === 'manual')
      throw Error('重试未完成，保留上次失败结果')
    entry.by = '本机独立验证'
    entry.check = action.check
    return next
  }
  if (action.kind === 'draft' || action.kind === 'error') {
    if (action.kind === 'draft' && actor?.kind === 'human') throw Error('人工节点无法调用 Bot')
    if (step.slot === 'tester' && !action.expert && action.kind === 'draft') {
      const ids = new Set(clauses(run.snapshot).map(c => c.id))
      if (!action.findings?.length || action.findings.some(f =>
        !ids.delete(f.id) || !f.reason.trim() || !['supported', 'failed', 'unverified'].includes(f.verdict)) || ids.size)
        throw Error('测试结论必须逐条对应当前验收编号')
      entry.findings = action.findings
    }
    if (action.expert) {
      consult(run, step, round, action.expert)
      entry.expert = action.expert
      entry.by = catalog[action.expert].label
    }
    entry.provider = actor?.botEngine ?? 'codex'
    entry.model = actor?.botConfig?.modelOverride
    return next
  }
  entry.by = operator?.displayName ?? '本地人工记录'
  if (action.kind === 'reject') {
    const index = run.plan.steps.findIndex(s => s.id === step.rejectTo)
    if (index < 0 || index >= run.cursor || run.log.filter(e => e.step.id === step.id && e.kind === 'reject').length >= 3) throw Error('无可用退回路径或已达三次上限，请重新编排')
    next.cursor = index
    if (index <= run.plan.steps.findIndex(s => s.slot === 'freeze')) next.revision = undefined
    return next
  }
  if (action.kind !== 'pass') throw Error('不支持的操作')
  if (step.approverId) {
    validateApproval(step, run.log.map(e => e.step))
    const approver = env.actors.find(a => a.teamId === run.plan.teamId && a.id === step.approverId && a.enabled && a.kind === 'human')
    if (!approver || action.approvedBy !== approver.id || (env.cloud && operator?.id !== approver.id)) throw Error('请指定审批人确认')
    entry.approvedBy = approver.id
    entry.by = approver.displayName
  }
  if (step.slot === 'coder') requireRepair(run, entry.text, action.evidence)
  if (run.plan.targets?.length > 1) {
    if (step.slot === 'contract') parseContract(entry.text)
    if (step.slot === 'coder') {
      const shared = contractOf(run)
      if (!shared) throw Error('缺少已确认契约')
      for (const d of run.plan.targets) {
        const id = deliveryId(d)
        if (!products(run).has(id) && !action.evidence?.[id]?.trim()) throw Error(d.projectName + ' 缺少交付副本或人工交付凭据')
        compareContract(shared, action.contracts?.[id] ?? '')
      }
      entry.contracts = action.contracts
      entry.evidence = action.evidence
    }
  }
  if (step.slot === 'tester' || step.slot === 'review') requireChecks(run)
  if (action.kind === 'pass' && step.slot === 'tester') {
    const items = clauses(run.snapshot)
    if (!items.length || items.some(c => !action.evidence?.[c.id]?.trim())) throw Error('请逐条补充实测证据')
    const gaps = reviewFindings(run).filter(f => f.verdict !== 'supported')
    if (gaps.some(f => !action.resolutions?.[f.id]?.trim())) throw Error('请补充未覆盖项或反例的人工裁定依据，或退回修改')
    entry.resolutions = Object.fromEntries(gaps.map(f => [f.id, action.resolutions![f.id].trim()]))
    entry.evidence = Object.fromEntries(items.map(c => [c.id, action.evidence![c.id].trim()]))
  }
  const draft = run.log.findLast(e => e.step.id === step.id && e.round === round && e.kind === 'draft' && !e.expert)
  entry.output = draft?.output && draft.text === entry.text && draft.step.actorId === step.actorId
    ? draft.output : outputFor(step, entry, run.revision)
  next.cursor++
  return next
}
