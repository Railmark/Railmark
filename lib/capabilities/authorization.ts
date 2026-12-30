import { ensureCurrent, generation, scopeKey } from '../cloud/scope'
import { useTeamStore } from '../cloud/team-store'
import type { TeamActor } from '../cloud/types'
import type { CollabSession } from '../collab/types'
import { Automation } from '../mygo-automation'
import { t } from '../i18n'
import { botCapabilities, capabilityLabel, resolveCapabilities } from './policy'

type Context = {
  sessionId: string, runId: string, stageId?: string, actorId: string, engine: string, requirementId: number,
  spaceKey: string, mode: string,
}

// Only the native approval dialog can mint this token. It is never part of
// the model prompt, workflow records, saved request or recovery payload.
export async function authorizeNode(session: CollabSession, actor: TeamActor, request: Context, signal: AbortSignal) {
  const stage = session.stages[session.stageIndex]
  const policy = stage.nodePolicy
  if (!policy || (!policy.capabilities && policy.capabilityActorId === undefined)) return
  const epoch = generation()
  const { sessionId, runId, stageId, actorId, engine, requirementId } = request
  const invalid = () => Error(t('当前执行身份或目标已变化，请重新核对本机权限。'))
  if (!session.workflowSnapshot || !runId || !stageId || stageId !== stage.id || session.id !== sessionId ||
      session.requirementId !== requirementId || session.runId !== runId || actor.id !== stage.actorId ||
      actorId !== String(actor.id)) throw invalid()
  const requested = resolveCapabilities(policy, actor)
  const scope = request.mode === 'cloud' ? request.spaceKey : 'desktop:' + request.spaceKey
  const check = () => {
    signal.throwIfAborted()
    ensureCurrent(epoch)
    if (scope !== scopeKey() || request.mode !== (session.workflowSnapshot?.cloud ? 'cloud' : 'local')) throw invalid()
    const state = useTeamStore.getState()
    const current = state.actors.find(a => a.id === actor.id && a.teamId === state.activeTeamId)
    if (!current || current.teamId !== actor.teamId || current.botEngine !== actor.botEngine ||
        current.botConfig?.modelOverride !== actor.botConfig?.modelOverride) throw invalid()
    resolveCapabilities(policy, current)
  }
  check()
  if (typeof Automation.authorizeCapabilities !== 'function') {
    if (requested.some(item => item.required)) throw Error(t('当前设备不支持所需能力，请更新桌面端。'))
    return
  }
  // Preselect optional items only. This never substitutes for native approval.
  const optional = requested.filter(item => !item.required)
  const includeOptional = optional.length && typeof window !== 'undefined' && window.confirm(
    t('是否同时申请这些可选能力？取消将跳过可选项，实际授权仍需本机确认。') + '\n' +
    optional.map(item => capabilityLabel(item.capability) + ' · ' + item.target).join('\n'))
  const node = includeOptional ? requested : requested.filter(item => item.required)
  if (!node.length) return
  check()
  const token = await Automation.authorizeCapabilities(scope, JSON.stringify({
    sessionId, runId, stageId, actorId, engine, requirementId, bot: botCapabilities(actor.botConfig?.capabilities), node,
  }))
  if (!token) {
    check()
    if (node.some(item => item.required)) throw Error(t('未取得必需的本机权限，已停止该节点。'))
    return
  }
  let closed = false
  const revoke = () => {
    if (closed) return
    closed = true
    void Automation.cancelCapabilityGrant(token).catch(() => {})
  }
  const unsubscribe = useTeamStore.subscribe(() => {
    try { check() } catch { revoke() }
  })
  signal.addEventListener('abort', revoke, { once: true })
  const close = () => {
    signal.removeEventListener('abort', revoke)
    unsubscribe()
    revoke()
  }
  try { check() } catch (error) { close(); throw error }
  return { token, check: () => { check(); if (closed) throw invalid() }, close }
}
