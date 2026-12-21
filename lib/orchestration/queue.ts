import type { Checkpoint } from './checkpoint'
import type { Journal } from './journal'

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

// Keep a durable intent before dispatch. Never silently repeat paid calls
// or edits after a crash. Completed branches are checkpointed individually.
export function enqueue(key: string, journal: Journal, label: string,
  publish: (record: Checkpoint) => void, execute: (commit: (patch: Partial<Checkpoint>) => Promise<void>) => Promise<void>) {
  if (active.has(key)) throw Error('当前需求已有排队任务')
  const id = crypto.randomUUID()
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let lost: unknown
  async function commit(patch: Partial<Checkpoint>) {
    if (lost) throw lost
    const before = journal.current()
    const next = { ...before, ...patch }
    await journal.save(before, next, id)
    publish(next)
  }
  const job = { id, label, at: new Date().toISOString() }
  const ready = commit({ job: { ...job, status: 'queued' } }).then(() => {
    heartbeat = setInterval(() => {
      void journal.renew(id).catch(err => { lost = err })
    }, 30_000)
  })
  const prior = tail
  const work = Promise.all([prior, ready]).then(async () => {
    await commit({ job: { ...job, status: 'running' } })
    try {
      await execute(commit)
      await commit({ job: undefined })
    } catch (e) {
      await commit({ job: { ...job, status: 'interrupted', reason: e instanceof Error ? e.message : '任务中断' } })
      throw e
    }
  }).finally(() => {
    clearInterval(heartbeat)
    active.delete(key)
  })
  active.set(key, work)
  tail = Promise.allSettled([prior, work]).then(() => { })
  return work
}
