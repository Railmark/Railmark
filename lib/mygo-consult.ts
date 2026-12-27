'use client'

import { Automation } from './mygo-automation'
import { ensureCurrent, generation } from './cloud/scope'
import { syncCloudExecutionSession } from './cloud/workflow-auth'
import type { BotEngine } from './cloud/types'

export type ConsultCredentials = Partial<Record<
  'openai' | 'anthropic' | 'grok' | 'gemini' | 'custom' | 'customBaseUrl', string>>

export interface ConsultScope {
  mode: 'team' | 'personal'
  teamId: number
  gitScope: string
  credentials?: ConsultCredentials
}

export interface ConsultNode {
  nodeId: string
  name: string
  engines: (BotEngine | `pi:${string}`)[]
  processed: boolean
}

export async function consultNode(
  scope: ConsultScope,
  action: 'status' | 'pair' | 'pulse' | 'forget',
  name = '',
): Promise<ConsultNode> {
  const token = generation()
  await syncCloudExecutionSession(scope.gitScope, scope.teamId, token)
  ensureCurrent(token)
  const { credentials, ...binding } = scope
  const request = { ...binding, action, name, credentials: action === 'pair' ? credentials : undefined }
  const data: string = await Automation.consultNode(JSON.stringify(request))
  ensureCurrent(token)
  return JSON.parse(data)
}

export interface ConsultReply {
  body?: string
  error?: string
  started: boolean
  tokens?: number
  engine: string
  model: string
}

export async function consultLocal(input: {
  spaceKey: string
  teamId: number
  requirementId: number
  commentId: string
  botId: number
}): Promise<ConsultReply> {
  const token = generation()
  const data: string = await Automation.consultLocal(JSON.stringify(input))
  ensureCurrent(token)
  return JSON.parse(data)
}
