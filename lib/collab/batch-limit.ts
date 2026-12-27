import { scopeKey } from '../cloud/scope'

export const batchLimits = [0, 1, 2, 3, 5]

function key(workflowId: number) {
  return 'railmark.collab.batch.' + JSON.stringify([scopeKey(), workflowId])
}

export function readBatchLimit(workflowId: number): number | undefined {
  if (workflowId <= 0) return 0
  try {
    const saved = localStorage.getItem(key(workflowId))
    if (saved === null) return 0
    return batchLimits.find(limit => String(limit) === saved)
  } catch {
    return undefined
  }
}

export function batchLimit(workflowId: number): number {
  return readBatchLimit(workflowId) ?? 0
}

export function saveBatchLimit(workflowId: number, limit: number) {
  if (workflowId <= 0 || !batchLimits.includes(limit)) return false
  try {
    localStorage.setItem(key(workflowId), String(limit))
    return true
  } catch {
    return false
  }
}
