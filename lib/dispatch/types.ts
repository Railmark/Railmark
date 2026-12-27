import type { BotEngine } from '../cloud/types'

export type DispatchMode = 'team' | 'personal'
export type DispatchMeter = 'amount' | 'calls'

export interface DispatchNode {
  id: string
  name: string
  kind: 'computer' | 'cloud'
  protocol: 1
  mode: DispatchMode
  engines: (BotEngine | `pi:${string}`)[]
  preferred: boolean
  online: boolean
  mine: boolean
  lastSeen: string
}

export interface DispatchPolicyInput {
  botId: number
  mode: DispatchMode
  nodeId?: string
  meter: DispatchMeter
  maxCost?: number
  model: string
}

export interface DispatchPolicy extends DispatchPolicyInput {
  version: string
  engine: BotEngine
}

export interface DispatchBudget {
  amount: number
  calls: number
  currency: 'CNY' | 'USD'
  timezone: string
}

export interface DispatchUsage {
  month: string
  amount: number
  calls: number
  reservedAmount: number
  reservedCalls: number
  tokens: number | null
  unknownTokens: number
  warnAmount: boolean
  warnCalls: boolean
}

export type DispatchStatus = 'queued' | 'claimed' | 'started' | 'answered' | 'failed' | 'expired' | 'unknown'
export interface DispatchJob {
  id: string
  requirementId: number
  commentId?: string
  sessionId?: string
  botId: number
  mode: DispatchMode
  meter: DispatchMeter
  nodeId?: string
  engine: BotEngine
  model: string
  version: string
  status: DispatchStatus
  reason?: string
  replyId?: string
  requester: string
  mine: boolean
  started: boolean
  createdAt: string
  expiresAt: string
  tokens?: number
  cost?: number
  maxCost?: number
  currency: string
  unsettled: boolean
}

export interface DispatchState {
  nodes: DispatchNode[]
  policies: DispatchPolicy[]
  budget: DispatchBudget | null
  usage: DispatchUsage
  jobs: DispatchJob[]
}

export interface DispatchQuestion {
  requirementId: number
  commentId: string
  botId: number
  mode: DispatchMode
  version: string
  nodeId?: string
  retryOf?: string
}

export interface DispatchResolution {
  jobId: string
  started: boolean
  cost?: number
}
