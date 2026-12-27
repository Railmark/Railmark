import { detectBotRunnersClient, type BotRunnerSnapshot } from '../bot-assist-client'
import { isDesktopRuntime } from '../cloud/runtime'
import { ensureCurrent, generation } from '../cloud/scope'
import type { TeamActor } from '../cloud/types'
import type { DispatchState } from '../dispatch'
import { t } from '../i18n'
import type { ConsultNode } from '../mygo-consult'
import { consultEngineLabel, supportsTeamPi } from './labels'

// Share one fresh snapshot across the stages of a single launch. Go still
// resolves the policy and reserves the actual device for each invocation.
export function createRunnerCheck(cloud: boolean) {
  if (!isDesktopRuntime()) throw Error(t('请在桌面端启动协作'))
  const epoch = generation()
  let state: DispatchState | undefined
  let local: ConsultNode | undefined
  let personal: BotRunnerSnapshot | undefined
  return async (actor: TeamActor, guest = false) => {
    ensureCurrent(epoch)
    if (cloud && !state) {
      const { dispatch } = await import('../dispatch')
      ensureCurrent(epoch)
      state = await dispatch.state()
      ensureCurrent(epoch)
      if (!Array.isArray(state?.policies)) throw Error(t('授权或设备已变化，请核对后重试'))
    }
    const engine = actor.botEngine ?? 'codex'
    const policy = state?.policies.find(p => p.botId === actor.id)
    if (policy && (policy.engine !== engine || !policy.version || !policy.model ||
        (policy.mode !== 'personal' && policy.mode !== 'team'))) throw Error(t('授权或设备已变化，请核对后重试'))
    if (policy?.mode === 'team') {
      const node = state?.nodes.find(n => n.id === policy.nodeId && n.mode === 'team')
      if (!node || !node.mine || node.kind !== 'computer' || node.protocol !== 1)
        throw Error(t('请在指定团队电脑执行'))
      if (!node.online) throw Error(t('执行电脑离线，请上线后手动重试'))
      if (!local) {
        const [{ nodeScope }, { consultNode }] = await Promise.all([import('./device'), import('../mygo-consult')])
        ensureCurrent(epoch)
        local = await consultNode(nodeScope('team'), 'status')
        ensureCurrent(epoch)
      }
      if (!local.nodeId || local.nodeId !== node.id) throw Error(t('请在指定团队电脑执行'))
      if (!local.engines.includes(engine) || !node.engines.includes(engine)) throw Error(t('电脑缺少指定引擎'))
      if (engine === 'pi' && (!supportsTeamPi(policy.model, node.engines) || !supportsTeamPi(policy.model, local.engines)))
        throw Error(t('请为 Pi 选择团队电脑已授权的模型提供商'))
      return policy
    }

    personal ??= await detectBotRunnersClient()
    ensureCurrent(epoch)
    if (personal.runtime !== 'desktop') throw Error(t('请在桌面端启动协作'))
    const available = engine === 'grok' || engine === 'custom'
      ? personal.directProviders?.some(d => d.id === engine && d.configured && (!guest || d.protocol === 'openai'))
      : personal.runners.some(r => r.id === engine && r.available)
    if (!available) throw Error(guest ? t('请在桌面端配置兼容 OpenAI 接口的直连服务')
      : t('未检测到 {0}', consultEngineLabel(engine)))
    return policy
  }
}
