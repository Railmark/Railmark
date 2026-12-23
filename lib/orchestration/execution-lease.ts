import type { Run } from './run'

// The queue creates the execution instance before acquisition. Only that instance
// can consume the capability; Repository instances keep independent write vaults.
type Secret = { leaseId: string, leaseToken: string }
type Grant = { team: number, key: string, secret: Secret, deadline: number, current: () => void, discard: () => void }
interface ExecutionInstance {
  install(grant: Grant): void
  credentials(team: number, key: string): Secret
  clear(): void
  seal(): void
}
const instances = new Map<string, ExecutionInstance>()
function instance(abort: (error: Error) => void) {
  let grant: Grant | undefined
  let sealed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => { clearTimeout(timer); grant?.discard(); grant = undefined }
  const expired = () => { clear(); abort(Error('云端任务租约已过期')) }
  return {
    install(next: Grant) {
      clearTimeout(timer)
      grant = next
      const ms = next.deadline - performance.now()
      if (!(ms > 0)) expired()
      else if (!sealed) timer = setTimeout(expired, ms)
    },
    seal() { sealed = true; clearTimeout(timer) },
    credentials(team: number, key: string): Secret {
      if (sealed || !grant || grant.team !== team || grant.key !== key || performance.now() >= grant.deadline)
        throw Error('当前执行实例缺少有效租约凭据')
      grant.current()
      return { leaseId: grant.secret.leaseId, leaseToken: grant.secret.leaseToken }
    }, clear,
  }
}
export function beginExecution(abort: (error: Error) => void) {
  const id = crypto.randomUUID(), state = instance(abort)
  instances.set(id, state)
  return { id, credentials: state.credentials, seal: state.seal, close() { instances.delete(id); state.clear() } }
}
// Repository gets a write-only sink; there is no lookup that returns secrets by job ID.
export function executionGrantSink(id: string) {
  const instance = instances.get(id)
  return instance && ((grant: Grant) => {
    if (instances.get(id) !== instance) { grant.discard(); throw Error('任务执行实例已失效') }
    instance.install(grant)
  })
}
export function runBinding(run: Run, step = run.plan.steps[run.cursor]) {
  return { runId: run.runId, stepId: step.id, epoch: run.log.filter(e => e.kind === 'freeze' || e.kind === 'reject').length,
    round: 1 + run.log.filter(e => e.step.id === step.id && ['reject', 'pass', 'proposal'].includes(e.kind)).length }
}
