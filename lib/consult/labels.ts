import { BOT_ENGINE_LABELS } from '../cloud/workflow-templates'
import type { BotEngine } from '../cloud/types'
import { t } from '../i18n'
import type { DispatchStatus } from '../dispatch'

export function statusText(status: DispatchStatus) {
  switch (status) {
    case 'queued': return t('等待电脑领取')
    case 'claimed': return t('电脑已领取')
    case 'started': return t('正在处理')
    case 'answered': return t('已完成')
    case 'failed': return t('未完成')
    case 'expired': return t('请求已过期')
    case 'unknown': return t('结果待核对，请联系管理员')
  }
}

export const consultEngineLabel = (engine: BotEngine) => engine === 'custom' ? t('兼容 API') : BOT_ENGINE_LABELS[engine]

export const isolatedEngine = (engine: BotEngine) => ['codex','claude','pi','custom','grok'].includes(engine)

export function supportsTeamPi(model: string, engines: readonly string[]) {
  const match = /^(openai|anthropic|google|xai)\/[^/]/.exec(model.trim())
  return !!match && engines.includes('pi:' + match[1])
}
