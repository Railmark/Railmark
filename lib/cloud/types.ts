import type { Edge, Node } from '@xyflow/react'

export type TeamRole = 'owner' | 'admin' | 'member'
export type ActorKind = 'human' | 'bot'
export type BotRole = 'planner' | 'coder' | 'verifier' | 'custom'
export type BotEngine = 'pi' | 'codex' | 'claude' | 'opencode' | 'gemini' | 'antigravity' | 'cursor' | 'grok' | 'custom'
export type BotReasoningEffort = 'off' | 'low' | 'medium' | 'high' | 'xhigh'
export type BotTriggerMode = 'manual' | 'auto'
export type WorkflowNodeKind = 'trigger' | 'bot' | 'review'

export interface BotCustomSkill {
  id: string
  name: string
  summary: string
  instructions: string
  source?: 'manual' | 'markdown' | 'registry'
  repo?: string
  skillId?: string
}

export type BotAvatarMaterial = 'flat' | 'glass' | 'fluffy'
export type BotAvatarMood = 'neutral' | 'happy'
export type BotAvatarState = 'idle' | 'thinking' | 'working' | 'waiting' | 'blocked' | 'done'

export interface BotAvatarCustomDef {
  version: 1
  id: string
  name?: string
  body: { path: string }
  eyes: { x: number; y: number; spacing: number; scale?: number }
}

export interface BotAvatarConfig {
  shape?: string
  color?: string
  material?: BotAvatarMaterial
  mood?: BotAvatarMood
  state?: BotAvatarState
  customDef?: BotAvatarCustomDef
}

export interface BotConfig {
  capabilities?: import('../capabilities/policy').BotCapability[]
  slotKey?: import('../orchestration/catalog').Slot
  roleLabel?: string
  modelOverride?: string
  reasoningEffort?: BotReasoningEffort
  customCommand?: string
  builtinSkillIds?: string[]
  customSkills?: BotCustomSkill[]
  avatar?: BotAvatarConfig
}

export interface CloudUser {
  id: string
  email: string
  name: string
}

export interface Team {
  spaceKey?: string
  membershipId?: number
  id: number
  name: string
  issuePrefix: string
  role: TeamRole
  source: 'local' | 'cloud'
}

export interface TeamActor {
  id: number
  teamId: number
  kind: ActorKind
  userId?: string
  displayName: string
  email?: string
  role?: TeamRole
  botRole?: BotRole
  botEngine?: BotEngine
  botPrompt?: string
  botConfig?: BotConfig
  triggerMode?: BotTriggerMode
  enabled: boolean
}

export interface SaveBotInput {
  id?: number
  teamId: number
  displayName: string
  botRole: BotRole
  botEngine: BotEngine
  botPrompt: string
  botConfig?: BotConfig
  triggerMode: BotTriggerMode
  enabled: boolean
}

export interface TeamInvite {
  id: number
  teamId: number
  token: string
  role: 'admin' | 'member'
  targetActorId?: number
  targetName?: string
  targetSquadIds?: number[]
  expiresAt: string
}

export interface TeamSquad {
  id: number
  teamId: number
  name: string
  issuePrefix: string
  description: string
  defaultWorkflowId?: number
  actorIds: number[]
}

export interface SaveSquadInput {
  id?: number
  teamId: number
  name: string
  issuePrefix: string
  description: string
  defaultWorkflowId?: number
  actorIds: number[]
}

export interface WorkflowNodeData extends Record<string, unknown> {
  kind: WorkflowNodeKind
  title: string
  subtitle?: string
  botActorId?: number
  botEngine?: BotEngine
  botRole?: BotRole
  inputNodeIds?: string[]
  condition?: keyof typeof import('../orchestration/risk').conditions
  triggerState?: string
  onPassState?: string
}

export type WorkflowNode = Node<WorkflowNodeData>
export type WorkflowEdge = Edge

export interface TeamWorkflow {
  id: number
  teamId: number
  name: string
  description: string
  isDefault: boolean
  enabled: boolean
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}
