import { scopeKey } from '../cloud/scope'

export interface QuotePart {
  blockId: string
  section?: string
  start: number
  text: string
  before: string
  after: string
}

export interface Message {
  id: string
  body: string
  replyTo?: string
  mentions?: number[]
  botMentions?: number[]
  anchor?: QuotePart[]
}

export interface Resolution {
  resolved: boolean
  at: string
  by: string
}

export interface Comment extends Message {
  requirementId: number
  rootId: string
  authorId: number
  authorName: string
  authorKind?: 'bot' | 'human'
  mine?: boolean
  canResolve?: boolean
  resolvedAt?: string
  resolutions?: Resolution[]
  createdAt: string
}

export const commentKey = (id: number) => 'railmark.discussion.v1:' + scopeKey() + ':' + id
export function localRows(id: number): Comment[] {
  return JSON.parse(window.localStorage.getItem(commentKey(id)) ?? '[]')
}
