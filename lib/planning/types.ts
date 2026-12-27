import type { Version } from '../mygo'
import type { VersionPlacement } from '../version-order'
import type { BusinessLineToneId } from '../business-lines'

export interface Line {
  id: number
  name: string
  description: string
  tone: BusinessLineToneId
  ownerId: number
  archivedAt: string
}

export interface Goal {
  businessLineId: number
  versionId: number
  ownerId: number
  goal: string
}

export interface Assignment {
  id: number
  versionId: number
  actorId: number
  role: string
  startDate: string
  endDate: string
  percent: number
  squadId: number
  revision: number
}

export interface CommentSource {
  requirementId: number
  commentId: string
}

export interface Question {
  clause?: string
  sources?: CommentSource[]
  id: string
  revision: number
  answerState?: 'draft' | 'confirmed' | 'invalid' | 'empty'
  answerActorId?: number
  answerActorName?: string
  answerAt?: string
  previousAnswer?: string
  previousSource?: { actorId?: number; actorName?: string; at?: string; revision: number; state?: string }
  needsRevision?: boolean
  question: string
  suggestion: string
  impact: string
  required: boolean
  answer: string
}

export interface Handoff {
  requirementId: number
  revision: number
  summary: string
  questions: Question[]
  resumeStatus?: 'product' | 'confirmed' | 'returned'
  status: 'product' | 'returned' | 'confirmed' | 'continued' | 'canceled' | 'transfer'
  productActorId: number
  engineerId: number
  actorId: number
  actorName: string
  action: string
  reason: string
  snapshot: string
  createdAt: string
  local: boolean
}

export interface Planning {
  revision: number
  lines: Line[]
  goals: Goal[]
  assignments: Assignment[]
  handoffs: Handoff[]
}

declare module '../mygo' {
  interface Workspace {
    planning?: Planning
  }
}
declare module '../mygo-tracker' {
  interface RequirementMetaInput {
    assigneeActorId?: number
  }
}
declare module '../cloud/types' {
  interface TeamActor {
    jobs?: string[]
  }
}

export interface PlannedSlot {
  plannedDate: string
  plannedStartTime: string
  plannedEndTime: string
}

export type Command =
  | { kind: 'order'; placements: VersionPlacement[] }
  | { kind: 'line'; line: Line }
  | { kind: 'goal'; goal: Goal; remove?: boolean }
  | { kind: 'assign'; save: Assignment[]; remove: number[]; confirmOverload?: boolean }
  | {
      kind: 'batch'
      ids: number[]
      versionId?: number
      businessLineId?: number
      assigneeActorId?: number
      squadId?: number
      plannedDate?: string
      plannedStartTime?: string
      plannedEndTime?: string
      dates?: 'keep' | 'clear' | 'clamp'
      scheduleById?: Record<number, PlannedSlot>
    }
  | {
      kind: 'handoff'
      requirementId: number
      action: 'submit' | 'draft' | 'return' | 'confirm' | 'continue' | 'transfer'
      expectedRound: number
      summary?: string
      questions?: Question[]
      reason?: string
      productActorId?: number
      engineerId?: number
    }
  | { kind: 'profile'; actorId: number; displayName: string; jobs: string[] }
  | { kind: 'depart'; actorId: number; replacementId: number; date: string; transferAssignments: boolean }
  | { kind: 'version'; version: Version; adjust?: boolean }
