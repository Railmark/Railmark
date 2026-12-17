import { scopeKey } from '../cloud/scope'

export interface Message {
  id: string
  body: string
  replyTo?: string
  mentions?: number[]
}

export interface Comment extends Message {
  requirementId: number
  rootId: string
  authorId: number
  authorName: string
  createdAt: string
}

export const commentKey = (id: number) => 'railmark.discussion.v1:' + scopeKey() + ':' + id
export function localRows(id: number): Comment[] {
  return JSON.parse(window.localStorage.getItem(commentKey(id)) ?? '[]')
}
