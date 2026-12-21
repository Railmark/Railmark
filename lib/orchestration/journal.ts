import { readCheckpoint, type Checkpoint } from './checkpoint'

type Bridge = (space: string, key: string, rev: number, body: string, owner: string) => Promise<{ locked?: boolean, revision: number, body: string }>
export class WorkflowLocked extends Error {}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Each editor serializes its own keystrokes. SQLite CAS protects other
// windows. Never fall back to a stale browser copy after a native failure.
export async function openJournal(storage: StorageLike, full: string, space: string, bridge: Bridge, line = false) {
  const key = full.slice(('railmark.workflow.v1:desktop:' + space + ':').length)
  const row = space ? await bridge(space, key, 0, '', '') : undefined
  if (row?.locked) throw new WorkflowLocked('其他窗口正在执行任务，等待完成或租约到期…')
  let revision = row?.revision ?? 0
  let raw = revision ? row!.body : storage.getItem(full)
  let record: Checkpoint = line ? { policy: JSON.parse(raw ?? '{}') } : readCheckpoint({ getItem: () => raw }, full)
  if (!record.policy || typeof record.policy !== 'object') throw Error('工作流配置无效')
  if (space && !revision && raw) {
    revision = (await bridge(space, key, 0, raw, '')).revision
    if (storage.getItem(full) === raw) storage.removeItem(full)
  }
  let writes = Promise.resolve()
  function save(expected: Checkpoint, next: Checkpoint, owner = '') {
    if (expected !== record) throw Error('编排状态已变化，请重新打开需求')
    const value = JSON.stringify(line ? next.policy : next)
    record = next
    writes = writes.then(async () => {
      if (space) revision = (await bridge(space, key, revision, value, owner)).revision
      else {
        if (storage.getItem(full) !== raw) throw Error('其他窗口已修改编排，请重新打开需求')
        storage.setItem(full, value)
        raw = value
      }
    })
    return writes
  }
  async function renew(owner: string) {
    if (space) await bridge(space, key, 0, '', owner)
  }
  async function changed() {
    const pending = writes
    // Keep unsaved edits visible when CAS fails. The editor reports the conflict.
    if (!await pending.then(() => true, () => false)) return false
    if (!space) return storage.getItem(full) !== raw
    const remote = await bridge(space, key, -1, '', '')
    if (pending !== writes) return false
    if (remote.locked) throw new WorkflowLocked('其他窗口正在执行任务，等待完成或租约到期…')
    return remote.revision !== revision
  }
  return { save, renew, changed, current: () => record, flush: () => writes }
}

export type Journal = Awaited<ReturnType<typeof openJournal>>
