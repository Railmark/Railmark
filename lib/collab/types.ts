import type { Answer, Question } from './questions'
import type { TeamActor } from '../cloud/types'
import type { Plan, Step } from '../orchestration/plan'
import type { NodePolicy } from './node-settings'
import type { NodeOutput, ReviewAction } from './node-output'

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
  stateApplication?: { messageId: string, revision: number, state: string }
  advice?: import('./bot-advice').Advice
  delivery?: import('./delivery-records').DeliveryRecord
  intervention?: import('./interventions').Intervention
  sourceAcceptanceHash?: string
  inputRevision?: number
  nodeOutput?: NodeOutput
  reviewAction?: ReviewAction
  transferTo?: number
  approvedNodeId?: string
  questions?: Question[]
  questionDocId?: string
  answers?: Answer[]
  answerTo?: string
  consultationId?: string
  recipients?: number[]
  referenceId?: string
  batchEnd?: true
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
export interface CollabStage extends Partial<Pick<Step, 'id' | 'inputs' | 'wave' | 'rejectTo' | 'approverId' | 'capability' | 'targetActors'>> {
  nodePolicy?: NodePolicy
  title: string
  actorId: number
  slot: string
}
export interface WorkflowSnapshot {
  privateRoles?: { requirementId:number, teamId:number, bots:TeamActor[] }
  acceptanceHash?: string
  stateBinding?: { revision: number, state: string }
  allowInvites?: boolean
  allowGuestBots?: boolean
  version: string
  name: string
  skipped: string[]
  skippedIds: string[]
  skipReasons?: Record<string, string>
  triggerState?: string
  onPassStates?: Record<string, string>
  pool?: number[]
  risk: Plan['risk']
  targetDigest: string
  cloud: boolean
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
  creatorActorId?: number
  workflowSnapshot?: WorkflowSnapshot
  stages: CollabStage[]
  stageIndex: number
  status: 'running' | 'blocked' | 'completed' | 'failed'
  gate?: { id: string, kind: 'question' | 'redteam' | 'acceptance', ownerActorId: number, reason: string, approval?: true, verification?: 'manual' | 'failed', contract?: 'shared' | 'delivery' }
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
  actorId?: string
  seq: number
  runId: string
  type: string
  timestamp: string
  payload: unknown
}
export type ConsultTarget = { openingId: string, actorId: number, part?: import('./message-part').MessagePart }
export type OnSubmissionSaved = (messageId: string) => void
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
  staleQuestions?: boolean
  conflict?: import('./ledger-cloud').SyncConflict
  resolveConflict?: (merge: boolean) => Promise<void>
  canOverride: boolean
  docId?: string
  anchor?: string
  consumeAnchor?: (sessionId: string, anchor: string) => void
  select: (id: string, docId?: string, anchor?: string) => void
  rename: (id: string, name: string) => Promise<void>
  answerQuestions?: (sessionId: string, gateId: string, answers: Answer[], onSaved?: OnSubmissionSaved) => Promise<void>
  consult?: (sessionId: string, text: string, referenceId?: string, resumeId?: string, stageId?: string,
    target?: ConsultTarget) => Promise<void>
  send: (text: string, action?: 'override' | 'retry' | 'accept' | 'abort' | 'manualEvidence' | 'returnCode' | 'contract' | 'retest' | 'refreshQuestions' | 'transfer' | 'reject', transferTo?: number, onSaved?: OnSubmissionSaved) => Promise<void>
  comment: (docId: string, anchor: string, text: string) => Promise<void>
  retryComment?: (sessionId: string, index: number) => Promise<void>
  piRunId?: string
  piWaiting?: boolean
  control?: (sessionId: string, runId: string, action: 'steer' | 'follow_up', text: string) => Promise<void>
  openRequirement: (id: number) => void
  openPool: () => void
}
