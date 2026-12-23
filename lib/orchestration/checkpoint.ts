import { sha256Hex } from './hash'
import type { Policy } from './plan'
import type { ContentOrigin } from './content-origin'
import type { Run } from './run'

export interface Pending {
  origin?: ContentOrigin
  contracts?: Record<string, string>
  approvedBy?: number
  text: string
  evidence: Record<string, string>
  resolutions: Record<string, string>
}
export interface Checkpoint {
  job?: import('./queue').Job
  policy: Policy
  run?: Run
  previous?: Run[]
  pending?: Pending
}

export const emptyPending: Pending = { text: '', evidence: {}, resolutions: {} }

export function readCheckpoint(storage: Pick<Storage, 'getItem'>, key: string): Checkpoint {
  const raw = storage.getItem(key)
  if (!raw) return { policy: {} }
  const data = JSON.parse(raw) as Checkpoint & { schemaVersion?: unknown }
  if (data?.schemaVersion !== undefined && data.schemaVersion !== 1)
    throw Error('不支持的编排记录版本，已保留原始记录')
  if (!data?.policy || typeof data.policy !== 'object' || (data.previous && !Array.isArray(data.previous)))
    throw Error('编排记录不完整，已保留原始记录')
  for (const run of [...(data.previous ?? []), ...(data.run ? [data.run] : [])]) {
    const withHash = run as Run & { snapshotHash?: unknown }
    if (typeof withHash.snapshotHash === 'string' && withHash.snapshotHash && sha256Hex(run.snapshot) !== withHash.snapshotHash)
      throw Error('无法恢复编排快照，已保留原始记录')
    const source = JSON.parse(run.snapshot)
    if (!Array.isArray(run.plan?.steps) || !Array.isArray(run.log) || !Number.isInteger(run.cursor) ||
      run.cursor < 0 || run.cursor > run.plan.steps.length || typeof source?.acceptance !== 'string' ||
      !Array.isArray(source.children)) throw Error('无法恢复编排快照，已保留原始记录')
  }
  return data
}

export function writeCheckpoint(storage: Pick<Storage, 'getItem' | 'setItem'>, key: string, expected: Checkpoint, next: Checkpoint) {
  const raw = storage.getItem(key)
  if ((raw ?? '{"policy":{}}') !== JSON.stringify(expected)) throw Error('编排已在其他窗口变更，请重新打开需求')
  storage.setItem(key, JSON.stringify(next))
}
