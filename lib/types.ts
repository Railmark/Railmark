import type { GROUPS } from './constants'
import type { Delivery } from './mygo'
import type { GitSnapshot } from './mygo-git'

export type Group = typeof GROUPS[number]['id']
export type TeamView = 'team-squads' | 'team-members' | 'team-staffing' | 'team-bots' | 'team-workflow'
export type MyWorkSection = 'items' | 'inbox'
export type View = 'dashboard' | 'collab' | 'my-work' | 'direction' | 'version' | 'requirement' | 'projects' | 'project' | TeamView

export interface GitRequest {
  projectId?:number
  directoryId: number
  name: string
  path: string
  requirementId?: number
  delivery?: Delivery
  resume?: { branchRef?: string, scrollTop: number, focusId: string }
}

export type GitStatus = Pick<GitSnapshot, 'directoryId' | 'checkedAt' | 'issue' | 'branch' | 'head' |
  'upstream' | 'pushTarget' | 'trackingKnown' | 'ahead' | 'behind' | 'staged' | 'unstaged' | 'untracked' | 'conflicted' | 'inProgressOp'>
