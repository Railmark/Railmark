import type { Checkpoint } from './checkpoint'
import type { Journal } from './journal'
import { beginExecution } from './execution-lease'

export interface Job {
  id?: string
  label: string
  status: 'queued' | 'running' | 'interrupted'
  at: string
  reason?: string
}

const active = new Map<string, Promise<void>>()
let tail = Promise.resolve()
export function pendingJob(key: string) { return active.get(key) }

export interface JobControl {
  jobId: string
  signal: AbortSignal
  credentials?: (team: number, key: string) => { leaseId: string, leaseToken: string }
}

export interface EnqueueOptions {
  signal?: AbortSignal
  onCancel?: (reason: unknown, jobId: string) => void
}

const HEARTBEAT_MS = 20_000
const FATAL_RENEW_RE = /\[(?:LEASE_|CAS_|SIGNOFF_|RUN_|STEP_|TEAM_|WORKFLOW_|DELIVERY_|REQUIREMENT_|VERSION_|ACTOR_)|过期|正在执行|接管|工作区已切换|权限|已取消|已发布|租约|登录状态失效|签署/

export function isFatalLeaseError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '')
  return FATAL_RENEW_RE.test(message)
}

// Keep a durable intent before dispatch. Never silently repeat paid calls
// or edits after a crash. Completed branches are checkpointed individually.
export function enqueue(
  key: string,
  journal: Journal,
  label: string,
  publish: (record: Checkpoint) => void,
  execute: (commit: (patch: Partial<Checkpoint>) => Promise<void>, control: JobControl) => Promise<void | Partial<Checkpoint>>,
  options?: EnqueueOptions,
) {
  if (active.has(key)) throw Error('当前需求已有排队任务')
  const controller = new AbortController()
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lost: unknown
  let renewing = false
  let finished = false
  let consecutiveFailures = 0
  let stop!: (reason: unknown) => void
  const stopped = new Promise<never>((_, reject) => { stop = reject })
  const instance = beginExecution(triggerAbort)
  const id = instance.id

  function triggerAbort(err: unknown) {
    if (finished || controller.signal.aborted) return
    lost = err
    instance.close()
    clearInterval(heartbeat)
    heartbeat = undefined
    controller.abort(err)
    stop(err)
    options?.onCancel?.(err, id)
  }

  const onExternalAbort = () => {
    triggerAbort(options?.signal?.reason ?? new Error('工作区已切换，已取消旧操作'))
  }
  if (options?.signal) {
    if (options.signal.aborted) onExternalAbort()
    else options.signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  async function commit(patch: Partial<Checkpoint>) {
    if (lost || controller.signal.aborted) throw lost ?? controller.signal.reason ?? new Error('任务已取消')
    const before = journal.current()
    const next = { ...before, ...patch }
    await journal.save(before, next, id)
    if (lost || controller.signal.aborted) throw lost ?? controller.signal.reason ?? new Error('任务已取消')
    publish(next)
  }

  const job = { id, label, at: new Date().toISOString() }
  const ready = commit({ job: { ...job, status: 'queued' } }).then(() => {
    if (finished || controller.signal.aborted) return
    heartbeat = setInterval(() => {
      if (finished || lost || renewing || controller.signal.aborted) return
      renewing = true
      void journal.renew(id).then(() => {
        if (finished || controller.signal.aborted) return
        consecutiveFailures = 0
      }, err => {
        if (finished || controller.signal.aborted) return
        if (isFatalLeaseError(err)) {
          triggerAbort(err)
          return
        }
        consecutiveFailures += 1
        if (consecutiveFailures >= 2) triggerAbort(err)
      }).finally(() => {
        renewing = false
      })
    }, HEARTBEAT_MS)
  })
  const prior = tail
  const control: JobControl = { jobId: id, signal: controller.signal, credentials: instance.credentials }
  const work = Promise.race([stopped, Promise.all([prior, ready]).then(async () => {
    await commit({ job: { ...job, status: 'running' } })
    try {
      const final = await execute(patch => {
        if (finished || 'job' in patch) throw Error('任务已终结或试图覆盖队列状态')
        return commit(patch)
      }, control)
      if (lost || controller.signal.aborted) throw lost ?? controller.signal.reason ?? new Error('任务已取消')
      finished = true
      instance.seal()
      clearInterval(heartbeat)
      await commit({ ...final, job: undefined })
    } catch (e) {
      const failure = lost ?? e
      if (!finished && !isFatalLeaseError(failure) && !lost) {
        finished = true
        instance.seal()
        clearInterval(heartbeat)
        try {
          await commit({ job: { ...job, status: 'interrupted', reason: failure instanceof Error ? failure.message : '任务中断' } })
        } catch { /* Preserve the original error if writing interrupted status also fails. */ }
      }
      throw failure
    }
  })]).finally(() => {
    finished = true
    clearInterval(heartbeat)
    heartbeat = undefined
    options?.signal?.removeEventListener('abort', onExternalAbort)
    instance.close()
    active.delete(key)
  })
  active.set(key, work)
  tail = Promise.allSettled([prior, work]).then(() => { })
  return work
}
