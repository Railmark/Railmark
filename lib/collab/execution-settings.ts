import { scopeKey } from '../cloud/scope'

export interface ExecutionSettings {
  busyRetries?: number
  replayRetries?: number
  parallel: boolean
  retry: boolean
  limit: 1 | 2
  flowLimit?: 1 | 2 | 'inherit'
}

const deviceLimit = 'railmark.collab.execution.limit'
const flowKey = (workflowId: number) => 'railmark.collab.execution.' + JSON.stringify([scopeKey(), workflowId])

const codeModeKey = (workflowId: number) => 'railmark.collab.code-mode.' + JSON.stringify([scopeKey(), workflowId])

export function codeModeEnabled(workflowId: number) {
  try { return localStorage.getItem(codeModeKey(workflowId)) !== 'false' }
  catch { return true }
}

export function saveCodeMode(workflowId: number, enabled: boolean) {
  if (workflowId <= 0) return false
  try {
    localStorage.setItem(codeModeKey(workflowId), String(enabled))
    return true
  } catch { return false }
}

function readSettings(workflowId: number) {
  let device: 1 | 2 = 2
  try {
    device = localStorage.getItem(deviceLimit) === '1' ? 1 : 2
    const data = JSON.parse(localStorage.getItem(flowKey(workflowId)) ?? '{}')
    const flow: ExecutionSettings['flowLimit'] = data.flowLimit === 1 || data.flowLimit === 2 ? data.flowLimit : 'inherit'
    return {
      device, flow, parallel: data.parallel === true, retry: data.retry === true,
    }
  } catch {
    return { device, flow: 'inherit' as const, parallel: false, retry: false }
  }
}

export function retrySettings(workflowId: number) {
  const limit = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 3 ? value : 0
  try {
    const data = JSON.parse(localStorage.getItem(flowKey(workflowId)) ?? '{}')
    return { busyRetries: limit(data.busyRetries ?? (data.retry ? 1 : 0)), replayRetries: limit(data.replayRetries) }
  } catch { return { busyRetries: 0, replayRetries: 0 } }
}

export function executionLimits(workflowId: number) {
  const { device, flow } = readSettings(workflowId)
  return { device, flow }
}

export function executionSettings(workflowId: number): ExecutionSettings {
  const { device, flow, parallel, retry } = readSettings(workflowId)
  return { parallel, retry, limit: device === 1 || flow === 1 ? 1 : 2 }
}

export function saveExecutionSettings(workflowId: number, change: Partial<ExecutionSettings>) {
  if (workflowId <= 0) return false
  if (change.limit != null && change.limit !== 1 && change.limit !== 2) return false
  if (change.flowLimit != null && ![1, 2, 'inherit'].includes(change.flowLimit)) return false
  if ([change.busyRetries, change.replayRetries].some(n => n != null && (!Number.isInteger(n) || n < 0 || n > 3))) return false
  try {
    if (change.limit) localStorage.setItem(deviceLimit, String(change.limit))
    if (change.parallel != null || change.retry != null || change.flowLimit != null ||
        change.busyRetries != null || change.replayRetries != null) {
      const current = readSettings(workflowId)
      const { parallel, retry, flowLimit } = { ...current, flowLimit: current.flow, ...change }
      const policy = retrySettings(workflowId)
      const busyRetries = change.busyRetries ?? (change.retry == null ? policy.busyRetries : retry ? 1 : 0)
      localStorage.setItem(flowKey(workflowId), JSON.stringify({ parallel, retry: busyRetries > 0, flowLimit,
        busyRetries, replayRetries: change.replayRetries ?? policy.replayRetries }))
    }
    return true
  } catch { return false }
}
