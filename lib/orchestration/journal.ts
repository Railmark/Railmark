import { readCheckpoint, type Checkpoint } from './checkpoint'
import { prepareJournal } from './journal-history'
import type { WorkflowArchiveClient, WorkflowArchiveReader } from '../cloud/workflow-history-client'

export interface WorkflowRecordResult {
  locked?: boolean
  revision: number
  body: string
  leaseExpiresAt?: string | null
  leaseOwnerIsSelf?: boolean
  serverNow?: string
}

export type WorkflowMigrationStatus =
  | 'current'
  | 'migrated'
  | 'read_only_frozen'
  | 'read_only_unmappable'
  | 'read_only_sensitive'

export interface WorkflowMigrationOutcome {
  record: Checkpoint
  readOnly?: boolean
  notice?: string
  status?: WorkflowMigrationStatus
  confirmable?: boolean
}

interface CollabRestart {
  sessionRevision: number
  signoffRevision: number
  leaseToken: string
}
export type WorkflowWriteIntent = 'transition' | 'restart' | CollabRestart

export interface WorkflowRecordBackend {
  key: string
  cloudTeamId?: number
  archives?: WorkflowArchiveClient
  command: (expected: number, body: string, owner: string, intent?: WorkflowWriteIntent) => Promise<WorkflowRecordResult>
  serialize?: (record: Checkpoint, line: boolean) => string
  deserialize?: (raw: string, line: boolean) => Checkpoint
  migrate?: (raw: string, record: Checkpoint, meta: { line: boolean, fromLocalCache: boolean }) => WorkflowMigrationOutcome
}

type Bridge = (space: string, key: string, rev: number, body: string, owner: string) => Promise<WorkflowRecordResult>
export class WorkflowLocked extends Error {}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function createLocalWorkflowBackend(space: string, key: string, bridge: Bridge): WorkflowRecordBackend {
  return {
    key,
    command: (expected, body, owner) => bridge(space, key, expected, body, owner),
  }
}

export interface JournalSaveOptions {
  debounceMs?: number
  collabRestart?: CollabRestart
}

export interface Journal {
  save: (expected: Checkpoint, next: Checkpoint, owner?: string, options?: JournalSaveOptions) => Promise<void>
  renew: (owner: string) => Promise<void>
  changed: () => Promise<boolean>
  current: () => Checkpoint
  flush: () => Promise<void>
  readonly readOnly: boolean
  readonly canRestart?: boolean
  readonly localHistory?: Checkpoint
  readonly localRaw?: string
  readonly archives?: WorkflowArchiveReader
  readonly notice?: string
  readonly migrationStatus?: WorkflowMigrationStatus
  confirmMigration?: () => Promise<void>
}

export function parseRecord(raw: string | null, full: string, line: boolean, backend?: WorkflowRecordBackend): Checkpoint {
  if (raw && backend?.deserialize) return backend.deserialize(raw, line)
  const record: Checkpoint = line ? { policy: JSON.parse(raw ?? '{}') } : readCheckpoint({ getItem: () => raw }, full)
  if (!record.policy || typeof record.policy !== 'object') throw Error('工作流配置无效')
  return record
}

function resolveBackend(full: string, backendOrSpace?: WorkflowRecordBackend | string, bridge?: Bridge) {
  if (!backendOrSpace) return undefined
  if (typeof backendOrSpace === 'string') {
    if (!bridge) throw Error('缺少本地编排存储桥接')
    const key = full.slice(('railmark.workflow.v1:desktop:' + backendOrSpace + ':').length)
    return createLocalWorkflowBackend(backendOrSpace, key, bridge)
  }
  return backendOrSpace
}

// Each editor serializes its own keystrokes. Remote CAS (SQLite or Supabase RPC)
// protects other windows and devices. Never fall back to a stale browser copy after failure.
export function openJournal(storage: StorageLike, full: string, backend?: WorkflowRecordBackend, line?: boolean): Promise<Journal>
export function openJournal(storage: StorageLike, full: string, space: string, bridge: Bridge, line?: boolean): Promise<Journal>
export async function openJournal(
  storage: StorageLike,
  full: string,
  backendOrSpace?: WorkflowRecordBackend | string,
  bridgeOrLine?: Bridge | boolean,
  lineFlag?: boolean,
): Promise<Journal> {
  const isLine = typeof backendOrSpace === 'string' ? Boolean(lineFlag) : Boolean(bridgeOrLine)
  const remote = resolveBackend(full, backendOrSpace, typeof bridgeOrLine === 'function' ? bridgeOrLine : undefined)
  const encode = (next: Checkpoint) => remote?.serialize ? remote.serialize(next, isLine) : JSON.stringify(isLine ? next.policy : next)
  const loaded = await prepareJournal(storage, full, isLine, remote, raw => parseRecord(raw, full, isLine, remote), encode)
  if (loaded.locked) throw new WorkflowLocked('其他窗口正在执行任务，等待完成或租约到期…')
  const { state, upload } = loaded

  type Waiter = { resolve: () => void, reject: (err: unknown) => void }
  type PendingDebounce = { timer: ReturnType<typeof setTimeout>, value: string, waiters: Waiter[] }
  let writes = Promise.resolve()
  let debounced: PendingDebounce | undefined
  function enqueueWrite(value: string, owner: string, intent?: WorkflowWriteIntent): Promise<void> {
    writes = writes.then(async () => {
      if (remote) state.revision = (await (intent ? remote.command(state.revision, value, owner, intent) : remote.command(state.revision, value, owner))).revision
      else {
        if (storage.getItem(full) !== state.raw) throw Error('其他窗口已修改编排，请重新打开需求')
        storage.setItem(full, value)
        state.raw = value
      }
    })
    return writes
  }
  function bindWaiters(promise: Promise<void>, waiters: Waiter[]) {
    promise.then(
      () => { for (const w of waiters) w.resolve() },
      err => { for (const w of waiters) w.reject(err) },
    )
  }
  function dispatchDebounced(): Promise<void> {
    const pending = debounced
    if (!pending) return writes
    clearTimeout(pending.timer)
    debounced = undefined
    const p = enqueueWrite(pending.value, '')
    bindWaiters(p, pending.waiters)
    return p
  }
  function save(expected: Checkpoint, next: Checkpoint, owner = '', options?: JournalSaveOptions) {
    if (expected !== state.record) throw Error('编排状态已变化，请重新打开需求')
    const restart = !owner && state.canRestart && !!next.run?.runId && !next.run.cursor && !next.run.log.length &&
      !next.job && !next.previous && !next.pending
    if (state.readOnly && !restart) throw Error(state.notice || '当前编排记录为只读历史，无法写入')
    const value = encode(next)
    if (options?.collabRestart) {
      if (!remote?.cloudTeamId || owner || !expected.run || !next.run?.collabSessionId || next.run.cursor ||
          next.run.log.length || next.pending || next.job || debounced) throw Error('无法重启当前协作编排')
      return enqueueWrite(value, '', options.collabRestart).then(() => { state.record = next })
    }
    if (restart) {
      // The archive stays accessible until the authoritative clean start succeeds.
      return remote!.command(state.revision, value, '', state.revision ? 'restart' : undefined).then(row => {
        state.revision = row.revision; state.record = next; state.readOnly = false
        state.notice = undefined; state.canRestart = false; state.confirmable = false
      })
    }
    const event = next.run?.log.at(-1)
    const intent = !owner && remote?.cloudTeamId && expected.run?.runId && expected.run.runId === next.run?.runId &&
      next.run.log.length === expected.run.log.length + 1 && event && ['pass','reject','freeze','transfer'].includes(event.kind) ? 'transition' : undefined
    state.record = next
    const debounceMs = options?.debounceMs ?? 0
    if (debounceMs > 0 && !owner && !intent) {
      return new Promise<void>((resolve, reject) => {
        if (debounced) {
          clearTimeout(debounced.timer)
          debounced.value = value
          debounced.waiters.push({ resolve, reject })
          debounced.timer = setTimeout(() => { void dispatchDebounced() }, debounceMs)
        } else {
          debounced = {
            value,
            waiters: [{ resolve, reject }],
            timer: setTimeout(() => { void dispatchDebounced() }, debounceMs),
          }
        }
      })
    }
    if (debounced) {
      const superseded = debounced
      clearTimeout(superseded.timer)
      debounced = undefined
      const p = enqueueWrite(value, owner, intent)
      bindWaiters(p, superseded.waiters)
      return p
    }
    return enqueueWrite(value, owner, intent)
  }
  async function renew(owner: string) {
    if (remote) await remote.command(0, '', owner)
  }
  async function changed() {
    if (debounced) return false
    const pending = writes
    // Keep unsaved edits visible when CAS fails. The editor reports the conflict.
    if (!await pending.then(() => true, () => false)) return false
    if (debounced || pending !== writes) return false
    if (!remote) return storage.getItem(full) !== state.raw
    const latest = await remote.command(-1, '', '')
    if (debounced || pending !== writes) return false
    if (latest.locked) throw new WorkflowLocked('其他窗口正在执行任务，等待完成或租约到期…')
    return latest.revision !== state.revision
  }
  function flush() {
    return debounced ? dispatchDebounced() : writes
  }
  const journal: Journal = {
    save,
    renew,
    changed,
    current: () => state.record,
    flush,
    get readOnly() { return state.readOnly },
    get canRestart() { return state.canRestart },
    get localHistory() { return state.localHistory },
    get localRaw() { return state.localRaw },
    archives: state.archives,
    get notice() { return state.notice },
    get migrationStatus() { return state.status },
    get confirmMigration() { return state.confirmable ? () => upload(true) : undefined },
  }
  return journal
}
