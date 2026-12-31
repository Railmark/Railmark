export type InboxSource = 'mentions' | 'review' | 'other'
export type InboxFilter = 'all' | 'unread' | 'pending'
export type InboxTarget =
  | { kind: 'comment'; requirementId: number; commentId: string }
  | { kind: 'handoff'; requirementId: number; revision: number; eventAt?: string; eventOrdinal?: number }
  | { kind: 'room' | 'gate'; sessionId: string; messageId: string; assignmentId?: string }

export interface InboxItem {
  id: string
  source: InboxSource
  target: InboxTarget
  createdAt: string
  title: string
  action: string
  author?: string
  excerpt?: string
  status?: string
  unread: boolean
  pending: boolean
  desktop?: 'mentions' | 'tasks' | 'results'
}

// Persist only source references. Load names, excerpts and current permissions from the workspace.
export interface ReviewEvent {
  id: string
  kind: 'gate' | 'result' | 'handoff'
  requirementId: number
  createdAt: string
  sessionId?: string
  messageId?: string
  revision?: number
  status?: 'product' | 'confirmed' | 'returned' | 'stale' | 'approved' | 'rejected'
    | 'approval' | 'acceptance' | 'redteam' | 'question'
  outcome?: 'approved' | 'rejected' | 'transferred' | 'completed' | 'canceled' | 'superseded'
  actorId?: number
  readAt?: string
}
