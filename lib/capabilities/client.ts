'use client'

import { gitScope } from '../cloud/local-git-bridge'
import { isDesktopRuntime } from '../cloud/runtime'
import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import { syncCloudExecutionSession } from '../cloud/workflow-auth'
import { t } from '../i18n'
import { Automation } from '../mygo-automation'

export interface CapabilityBinding {
  id: string
  label: string
  provider: string
  capability: string
  environment: string
  verified: boolean
  revision: number
}

export interface CapabilityGrant {
  id: string
  actorId: string
  runId: string
  targets: string[]
  expiresAt: string
  paused: boolean
}

export interface CapabilityProvider {
  id: string
  available: boolean
  capabilities: string[]
}

export interface CenterSnapshot {
  providers: CapabilityProvider[]
  bindings: CapabilityBinding[]
  activity: { target: string; capability: string; status: string; code?: string; at: string }[]
  grants: CapabilityGrant[]
}

export type BindingInput = Omit<CapabilityBinding, 'verified' | 'revision'> & {
  endpoint: string
  config: string
}

export type CenterRequest =
  | { action: 'list' }
  | { action: 'bind'; binding: BindingInput; revision?: number }
  | { action: 'rename'; id: string; revision: number; label: string }
  | { action: 'verify'; id: string; revision: number; secret?: string }
  | { action: 'unbind'; id: string; revision: number }
  | { action: 'pause' | 'resume' | 'takeover' | 'revoke'; id: string }

export async function capabilityScope(): Promise<string> {
  if (!isDesktopRuntime()) throw Error(t('请在桌面端检测和管理本机工具。'))
  const epoch = generation()
  const state = useTeamStore.getState()
  const team = state.teams.find(item => item.id === state.activeTeamId)
  if (!team) throw Error(t('请先选择工作区。'))
  if (team.source === 'cloud') await syncCloudExecutionSession(gitScope(), team.id, epoch)
  ensureCurrent(epoch)
  return scopeKey(state)
}

export async function capabilityCenter(request: CenterRequest = { action: 'list' }): Promise<CenterSnapshot> {
  const epoch = generation()
  const scope = await capabilityScope()
  ensureCurrent(epoch)
  const raw = await Automation.capabilityCenter(scope, JSON.stringify(request))
  ensureCurrent(epoch)
  const response: CenterSnapshot = JSON.parse(raw)
  if (!Array.isArray(response.providers)) throw Error(t('当前桌面版本不支持能力中心，请更新后重试。'))
  // Only safe display fields leave the bridge. Never persist a connection or secret in the web workspace.
  return {
    providers: response.providers.sort((a, b) => a.id.localeCompare(b.id)),
    bindings: (response.bindings ?? []).map(({ id, label, provider, capability, environment, verified, revision }) =>
      ({ id, label, provider, capability, environment, verified, revision })),
    grants: response.grants ?? [],
    activity: response.activity ?? [],
  }
}
