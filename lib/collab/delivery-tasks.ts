import type { CollabSession } from './types'
import type { DeliveryRecord, DeliveryTask } from './delivery-records'
import { activeSummary } from './flow-inputs'
import { codingInputs } from './coding-inputs'
import type { Requirement } from '../mygo'

export function activeTasks(s: CollabSession) {
  for (let i = s.stageIndex; i >= 0; i--) {
    if (!['coder', 'architect'].includes(s.stages[i].slot)) continue
    const tasks = activeSummary(s, i)?.delivery?.tasks
    if (tasks?.length) return tasks
  }
  return []
}

export function repairScope(s: CollabSession, record: DeliveryRecord) {
  const failed = record.checks.filter(c => c.status === 'failed')
  const affected = new Set(failed.map(c => c.target))
  const tags = new Set(failed.flatMap(c => c.runs?.flatMap(run => run.failed ?? []) ?? []))
  const tasks = activeTasks(s)
  const selected = new Set<string>()
  for (let i = 0; i < tasks.length; i++) {
    for (const task of tasks) {
      if (task.dependsOn.some(id => selected.has(id)) ||
        (task.targets.some(id => failed.some(c => c.target === id)) && (!tags.size || task.tags.some(id => tags.has(id))))) {
        selected.add(task.id)
      }
    }
  }
  for (const task of tasks) if (selected.has(task.id)) {
    task.targets.forEach(id => affected.add(id))
    task.tags.forEach(id => tags.add(id))
  }
  return { targets: [...affected].sort((a, b) => a - b), tags: [...tags], tasks: [...selected] }
}

export function taskStatus(s: CollabSession, task: DeliveryTask): '待返修' | '已实测' | '待验证' | '等待前置任务' | '研发中' | '待研发' {
  if (!task.targets.length) return '待研发'
  const coder = s.stages.findIndex(st => st.slot === 'coder')
  const tester = s.stages.findIndex(st => st.slot === 'tester')
  const coding = activeSummary(s, coder)?.delivery?.checks
  const tests = activeSummary(s, tester)?.delivery?.checks
  const failed = s.messages.findLast(m => m.type === 'failed' && m.stageIndex === tester)?.delivery
  if (failed && s.status === 'blocked' && s.gate?.verification === 'failed' &&
    repairScope(s, failed).tasks.includes(task.id)) return '待返修'
  const completed = (item: DeliveryTask) => item.targets.every(id => tests?.some(c => c.target === id && c.status === 'passed' &&
    item.tags.every(tag => c.runs?.some(run => run.status === 'passed' && run.exitCode === 0 && run.passed?.includes(tag)))))
  const tasks = activeTasks(s)
  const waiting = new Set(task.dependsOn)
  for (let i = 0; i < tasks.length; i++)
    for (const dep of tasks) if (waiting.has(dep.id)) dep.dependsOn.forEach(id => waiting.add(id))
  if (waiting.size && tasks.filter(dep => waiting.has(dep.id) && completed(dep)).length !== waiting.size) return '等待前置任务'
  if (completed(task)) return '已实测'
  if (coding && task.targets.every(id => coding.some(c => c.target === id))) return '待验证'
  return s.stageIndex === coder ? '研发中' : '待研发'
}

// The only reusable input is the exact original signed context. A free-form
// correction, changed plan, changed target or new signature requires a rebuild.
export function repairInputs(s: CollabSession, req: Requirement, coder: number) {
  if (!s.workflowSnapshot || req.projects.length < 2) return
  const index = s.messages.findLastIndex(m => m.returnTo === coder)
  const note = s.messages[index]
  if (!note?.delivery?.repairOf || s.stages[note.stageIndex!]?.slot !== 'tester') return
  const prior = { ...s, messages: s.messages.slice(0, index), stageIndex: note.stageIndex! }
  const failed = prior.messages.findLast(m => m.type === 'failed' && m.stageIndex === prior.stageIndex)
  if (!failed?.delivery || failed.id !== note.delivery.repairOf || !failed.delivery.checks.some(c => c.status === 'failed')) return
  const scope = repairScope(prior, failed.delivery)
  if (!scope.targets.length || scope.targets.some(id => !req.projects[id - 1])) return
  const current = codingInputs(s, coder, req)
  const withoutRepair = codingInputs({ ...s, messages: s.messages.filter(m => m !== note) }, coder, req)
  const old = codingInputs(prior, coder, req)
  if (old.hash !== withoutRepair.hash || current.hash === old.hash) return
  return { scope, hash: old.hash, checks: failed.delivery.checks }
}
