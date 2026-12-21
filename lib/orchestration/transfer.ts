import { candidates, validateApproval, validateSeparation } from './registry'
import type { Environment, Run, Entry } from './run'

export function transfer(run: Run, env: Environment, id: number, reason: string, approval = false): Run {
  const step = run.plan.steps[run.cursor]
  if (!step || step.slot === 'freeze' || !reason.trim() || run.snapshot !== env.snapshot) throw Error('请核对当前节点并填写转交原因')
  const people = env.actors.filter(a => a.teamId === run.plan.teamId && a.enabled)
  const operator = people.find(a => a.kind === 'human' && (env.cloud ? env.userId && a.userId === env.userId : a.role === 'owner'))
  if (env.cloud && (!operator || (!['owner', 'admin'].includes(operator.role ?? '') && (approval || operator.id !== step.actorId)))) throw Error('无权转交')
  if (env.cloud && approval && operator?.id === id) throw Error('不能将审批转交给自己')
  const actor = (approval ? people.filter(a => a.kind === 'human') : candidates(people, step)).find(a => a.id === id)
  if (!actor || (run.plan.pool && !run.plan.pool.includes(id)) || id === (approval ? step.approverId : step.actorId))
    throw Error('请选择其他可用成员')
  const steps = run.plan.steps.slice()
  steps[run.cursor] = approval ? { ...step, approverId: id } : { ...step, actorId: id, targetActors: undefined }
  validateApproval(steps[run.cursor], [step, ...run.log.map(e => e.step)])
  validateSeparation([...steps, ...run.log.filter(e => e.kind === 'edit' || e.kind === 'pass').map(e => e.step)])
  const entry: Entry = {
    step, kind: 'transfer', by: operator?.displayName ?? '本地记录', operatorId: operator?.id,
    round: 1 + run.log.filter(e => e.step.id === step.id && ['pass', 'reject', 'proposal'].includes(e.kind)).length,
    at: new Date().toISOString(), text: (approval ? '审批转交给' : '执行转交给') + actor.displayName + ' · ' + reason.trim()
  }
  return { ...run, plan: { ...run.plan, steps }, log: [...run.log, entry] }
}
