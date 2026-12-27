import type { TeamActor, TeamWorkflow } from '../cloud/types'
import type { Step } from './plan'
import { conditions, matches, type assess } from './risk'
import { REQUIREMENT_STATES } from '../constants'

export const independent = ['sre', 'sql_review', 'contract', 'custom']

export function slotForBot(actor: TeamActor): Step['slot'] {
  const role = actor.botRole
  return actor.botConfig?.slotKey ??
    (role === 'planner' ? 'architect' : role === 'verifier' ? 'tester' : role === 'coder' ? 'coder' : 'custom')
}

export function graphSteps(flow: TeamWorkflow, actors: TeamActor[], risk: ReturnType<typeof assess>) {
  const { nodes, edges } = flow
  const roots = nodes.filter(n => n.data.kind === 'trigger')
  const byId = new Map(nodes.map(n => [n.id, n]))
  if (roots.length !== 1 || byId.size !== nodes.length || nodes.length > 128 ||
    edges.some(e => !byId.has(e.source) || !byId.has(e.target) || e.source === e.target || e.target === roots[0].id))
    throw Error('工作流入口或连线无效')
  const seen = new Set<string>(), path = new Set<string>()
  const returns = new Map<string, string>()
  const parents = new Map(nodes.map(n => [n.id, new Set<string>()]))
  function visit(id: string) {
    if (seen.has(id)) return
    seen.add(id)
    path.add(id)
    for (const edge of edges.filter(e => e.source === id)) {
      if (path.has(edge.target)) {
        if (returns.has(id)) throw Error('同一节点只能有一个退回目标')
        returns.set(id, edge.target)
      } else {
        parents.get(edge.target)!.add(id)
        visit(edge.target)
      }
    }
    path.delete(id)
  }
  visit(roots[0].id)
  for (const incoming of parents.values()) {
    if (incoming.has(roots[0].id) && incoming.size > 1) throw Error('入口不能绕过前置节点直达汇合点')
  }
  if (seen.size !== nodes.length) throw Error('工作流存在未连接的节点')
  const triggerState = roots[0].data.triggerState
  const onPassStates = Object.fromEntries(nodes.filter(n => n.data.kind !== 'trigger' && n.data.onPassState)
    .map(n => [n.id, n.data.onPassState!]))
  if ([triggerState, ...Object.values(onPassStates)].some(state => state && !REQUIREMENT_STATES.some(s => s.id === state)))
    throw Error('编排流需求状态无效')
  const steps: Step[] = []
  const skipReasons: Record<string, string> = Object.create(null)
  const done = new Set([roots[0].id])
  const upstream = new Map<string, string[]>([[roots[0].id, []]])
  const ancestors = new Map<string, Set<string>>()
  let wave = 0
  while (done.size < nodes.length) {
    const ready = nodes.filter(n => !done.has(n.id) && [...parents.get(n.id)!].every(p => done.has(p)))
    if (!ready.length) throw Error('主流程存在循环')
    const stage: Step[] = []
    for (const { id, data } of ready) {
      done.add(id)
      const actor = actors.find(a => a.kind === 'bot' && a.id === data.botActorId)
      if (data.kind !== 'review' && (data.kind !== 'bot' || !actor)) throw Error('请重新绑定节点 ' + data.title)
      const slot = data.kind === 'review' ? 'review' : slotForBot(actor!)
      if (data.condition && data.condition !== 'always' && !independent.includes(slot)) throw Error('仅可给咨询或专家节点配置条件')
      const incoming = [...parents.get(id)!]
      const allowed = new Set(incoming.flatMap(parent => [parent, ...ancestors.get(parent) ?? []]))
      ancestors.set(id, allowed)
      if (data.inputNodeIds?.some(source => !allowed.has(source))) throw Error('请只引用连线可达的上游产物')
      const inputs = [...new Set((data.inputNodeIds ?? incoming).flatMap(parent => upstream.get(parent)!))]
      if (!matches(data.condition, risk)) {
        const condition = data.condition as keyof typeof conditions
        const actual = condition === 'multi' || condition === 'single'
          ? conditions[risk.multi ? 'multi' : 'single'] : 'L' + risk.level
        skipReasons[id] = conditions[condition] + ' · ' + actual
        upstream.set(id, inputs)
        continue
      }
      upstream.set(id, [id])
      const rejectTo = returns.get(id)
      if (rejectTo && !steps.some(s => s.id === rejectTo) && !Object.hasOwn(skipReasons, rejectTo))
        throw Error('退回目标未启用或尚未执行')
      stage.push({ id, slot, inputs, actorId: slot === 'review' ? undefined : actor?.id, label: data.title,
        rejectTo: rejectTo && Object.hasOwn(skipReasons, rejectTo) ? undefined : rejectTo })
    }
    if (stage.length > 1) {
      if (stage.some(s => !independent.includes(s.slot)) || stage.length > 6)
        throw Error('并行分支仅支持最多六个独立专家，研发请用多仓并行')
      wave++
      for (const s of stage) s.wave = wave
    }
    steps.push(...stage)
  }
  if (!steps.length) throw Error('没有可执行节点')
  const skipped = nodes.filter(n => Object.hasOwn(skipReasons, n.id)).map(n => n.data.title)
  return { steps, skipped, skipReasons, triggerState: triggerState || undefined, onPassStates }
}
