import type { BotEngine } from '../cloud/types'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { ask } from './agent'
import { generateArrangement } from './arrangement'
import { privateCopy, pruneBots, roleFor, type BotIdea, type TaskRole } from './builder-actors'
import { label as l, type Arrangement, type Draft } from './draft'
import { stale } from './requirement'

export { actorChoices, assignActor, assignBot, roleFor, type BotIdea, type TaskRole } from './builder-actors'
export type BuilderTask = { id: string; role: TaskRole | 'review'; title: string }

export function workflowTasks(d: Draft, a: Arrangement) {
  const { nodes, edges } = a.flow
  const ordered = nodes.filter(n => n.data.kind === 'trigger')
  let serial = ordered.length === 1
  // Canvas node order may be unrelated to execution order. Only rebuild
  // straight chains with the standard tester-to-coder return edge.
  while (serial && ordered.length < nodes.length) {
    const prev = ordered.at(-1)!
    const next = edges.filter(e => e.source === prev.id && !ordered.some(n => n.id === e.target))
    const node = next.length === 1 && nodes.find(n => n.id === next[0].target)
    if (!node) break
    ordered.push(node)
  }
  serial = serial && ordered.length === nodes.length
  const tasks = (serial ? ordered : nodes).filter(n => n.data.kind !== 'trigger').map(n => {
    const role = roleFor(d, a, n.id)
    if (!role || role === 'freeze') throw stale()
    if (role === 'review' || n.data.inputNodeIds || n.data.condition || n.data.onPassState) serial = false
    return { id: n.id, title: n.data.title, role }
  })
  const returns = edges.filter(e => ordered.findIndex(n => n.id === e.source) >= ordered.findIndex(n => n.id === e.target))
  if (returns.some(e => tasks.find(t => e.source === t.id)?.role !== 'tester' ||
    tasks.find(t => e.target === t.id)?.role !== 'coder')) serial = false
  return { tasks, serial }
}

export function workflowProblem(name: string, tasks: BuilderTask[], multi: boolean) {
  if (!name.trim() || name.trim().length > 80) return l('请填写流程名称，最多 80 个字符', 'Enter a workflow name up to 80 characters.')
  if (!tasks.length) return l('至少添加一项任务', 'Add at least one task.')
  if (tasks.some(t => !t.title.trim() || t.title.trim().length > 80))
    return l('请填写每项任务，最多 80 个字符', 'Enter each task name, up to 80 characters.')
  if ([name, ...tasks.map(t => t.title)].some(detectMachineLeakReason))
    return l('请移除源码、凭据或本机路径', 'Remove source, credentials and local paths.')
  const roles = tasks.map(t => t.role)
  const coder = roles.indexOf('coder')
  if (coder !== roles.lastIndexOf('coder')) return l('每个流程只能有一项研发实现任务', 'Use one implementation task per workflow.')
  if (coder >= 0 && roles.indexOf('tester') <= coder)
    return l('请在研发实现之后安排独立测试', 'Schedule independent testing after implementation.')
  if (multi && coder >= 0 && (roles.indexOf('contract') < 0 || roles.lastIndexOf('contract') >= coder ||
      roles.indexOf('contract') !== roles.lastIndexOf('contract')))
    return l('多目标交付需要在研发前安排一次接口契约检查', 'Add one contract check before multi-target implementation.')
  const first = roles.findIndex(r => r !== 'clarifier' && r !== 'spec_reviewer')
  if (first >= 0 && roles.slice(first).some(r => r === 'clarifier' || r === 'spec_reviewer'))
    return l('请把需求澄清与评审放在交付任务之前', 'Place clarification and specification review before delivery.')
  if (roles[0] === 'spec_reviewer') return l('需求评审前需要先澄清需求', 'Clarify the requirement before reviewing it.')
}

export function manualWorkflow(d: Draft, name: string, rows: BuilderTask[], initial?: Arrangement): Arrangement {
  if (!d.confirmed || !['flows', 'preview'].includes(d.phase) || d.request || d.intent || d.result) throw stale()
  const tasks = rows.map(row => ({ ...row, title: row.title.trim() }))
  const problem = workflowProblem(name, tasks, d.targets.length > 1)
  if (problem) throw Error(problem)
  const ids = new Set(tasks.map(t => t.id))
  const old = initial && workflowTasks(d, initial)
  const next = initial && privateCopy(initial)
  const start = next?.flow.nodes.find(n => n.data.kind === 'trigger')
  if (ids.size !== tasks.length || ids.has(start?.id ?? 'trigger') || tasks.some(t => !t.id ||
    old?.tasks.some(prev => prev.id === t.id && prev.role !== t.role))) throw stale()
  const title = name.trim()
  // Renaming an existing graph must not flatten branches, conditions,
  // explicit approval gates or custom return paths.
  if (old && initial && next && tasks.length === old.tasks.length && tasks.every((t, i) => t.id === old.tasks[i].id)) {
    if (title === initial.flow.name && tasks.every((t, i) => t.title === old.tasks[i].title)) return initial
    next.flow.name = title
    for (const task of tasks) next.flow.nodes.find(n => n.id === task.id)!.data.title = task.title
    return next
  }
  if (old && !old.serial) throw Error(l('请保留原流程的分支与审核节点', 'Preserve the workflow branches and review stages.'))
  if (tasks.length > 16) throw Error(l('最多添加 16 项任务', 'Use at most 16 tasks.'))
  const generated = generateArrangement(
    { ...d, phase: 'flows', rejected: true },
    { title, steps: tasks.map(({ title, role }) => ({ title, role, instructions: '' })) },
    d.botEngine || 'codex',
  )
  const flow = generated.flow
  const mapping = new Map(flow.nodes.map((n, i) => [n.id, i ? tasks[i - 1].id : start?.id ?? n.id]))
  flow.nodes = flow.nodes.map(n => {
    const id = mapping.get(n.id)!
    const saved = next?.flow.nodes.find(old => old.id === id)
    if (!saved) return { ...n, id }
    if (saved !== start) saved.data.title = n.data.title
    return { ...saved, position: n.position }
  })
  flow.edges = flow.edges.map(e => ({ ...e, source: mapping.get(e.source)!, target: mapping.get(e.target)! }))
  if (!next) return generated
  next.flow = { ...next.flow, name: title, nodes: flow.nodes, edges: flow.edges }
  next.bots.push(...generated.bots)
  for (const key of Object.keys(next.edits)) if (!ids.has(key)) delete next.edits[key]
  for (const key of Object.keys(next.assignments ?? {})) if (!ids.has(key)) delete next.assignments![key]
  return pruneBots(next)
}

export async function draftBot(scope: string, d: Draft, a: Arrangement, nodeId: string, engine: BotEngine): Promise<BotIdea> {
  const role = roleFor(d, a, nodeId)
  const task = a.flow.nodes.find(n => n.id === nodeId)
  if (!role || !task || task.data.kind !== 'bot' || !d.confirmed || d.request || d.intent || d.result) throw stale()
  const reply = await ask(scope, d, 'bot', '', [{ role, title: task.data.title, instructions: a.edits[nodeId] || task.data.subtitle }])
  const step = reply.steps?.[0]
  if (!step || reply.steps?.length !== 1 || step.role !== role || !step.instructions.trim() ||
      step.title.trim().length > 64 || step.instructions.length > 1800 || roleFor(d, a, nodeId) !== role)
    throw Error(l('Bot 草稿与当前任务不匹配，请重试或手动填写', 'Bot draft does not match the task. Retry or enter it manually.'))
  return { name: step.title.trim(), instructions: step.instructions.trim(), engine }
}
