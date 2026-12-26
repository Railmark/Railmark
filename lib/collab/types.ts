import type { TeamActor } from '../cloud/types'

export type DocKind = 'requirement' | 'plan' | 'report'
export interface CollabDoc {
  retestRequired?: boolean
  requirementDocId?: string
  planDocId?: string
  requirementRevision?: number
  baseline?: { text: string, origin: string, revisedBy: string }[]
  acceptance?: string[]
  sourceAcceptanceHash?: string
  id: string
  kind: DocKind
  version: number
  title: string
  summary: string
  markdown: string
  actorId: number
  createdAt: string
}
export interface CollabMessage {
  retestBasis?: string
  reviewedDocId?: string
  contractApproval?: 'shared' | 'delivery'
  returnTo?: number
  stageIndex?: number
  commentIndex?: number
  canceled?: boolean
  id: string
  type: 'plan' | 'question' | 'summary' | 'human' | 'failed'
  actorId: number
  text: string
  createdAt: string
  options?: string[]
  unverifiedItems?: string[]
  docId?: string
}
export interface CollabStage {
  title: string
  actorId: number
  slot: string
}
export interface CollabComment {
  docId: string
  anchor: string
  text: string
  actorId: number
  createdAt: string
}
export interface CollabSession {
  id: string
  requirementId: number
  requirementKey: string
  name: string
  workflowId: number
  stages: CollabStage[]
  stageIndex: number
  status: 'running' | 'blocked' | 'completed' | 'failed'
  gate?: { id: string, kind: 'question' | 'redteam' | 'acceptance', ownerActorId: number, reason: string, verification?: 'manual' | 'failed', contract?: 'shared' | 'delivery' }
  messages: CollabMessage[]
  docs: CollabDoc[]
  comments: CollabComment[]
  assets: { name: string, kind: 'image' | 'file', url: string }[]
  updatedAt: string
  revision: number
  runId?: string
  lease?: { owner: string, stage: string, expiresAt: string }
  override?: { actorId: number, reason: string, gateId: string }
}
export interface ActivityEvent {
  seq: number
  runId: string
  type: string
  timestamp: string
  payload: unknown
}
export interface CollabView {
  sessions: CollabSession[]
  session?: CollabSession
  actors: TeamActor[]
  myActorId: number
  branches: string[]
  events: ActivityEvent[]
  busy: boolean
  readOnly?: boolean
  error: string
  offline: boolean
  staleReport?: boolean
  conflict?: import('./ledger-cloud').SyncConflict
  resolveConflict?: (merge: boolean) => Promise<void>
  canOverride: boolean
  docId?: string
  anchor?: string
  consumeAnchor?: (sessionId: string, anchor: string) => void
  select: (id: string, docId?: string, anchor?: string) => void
  rename: (id: string, name: string) => Promise<void>
  send: (text: string, action?: 'override' | 'retry' | 'accept' | 'abort' | 'manualEvidence' | 'returnCode' | 'contract' | 'retest') => Promise<void>
  comment: (docId: string, anchor: string, text: string) => Promise<void>
  retryComment?: (sessionId: string, index: number) => Promise<void>
  piRunId?: string
  piWaiting?: boolean
  control?: (sessionId: string, runId: string, action: 'steer' | 'follow_up', text: string) => Promise<void>
  openRequirement: (id: number) => void
  openPool: () => void
}
