import { t } from '../i18n'
import type { BotEngine, BotReasoningEffort } from './types'

export function validPiModel(id: string) {
  return id.length <= 128 && /^[a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.:/@+\[\]-]*$/i.test(id)
}

export type BotReasoningChoice = 'default' | BotReasoningEffort

export const VALID_REASONING_EFFORTS: readonly BotReasoningEffort[] = [
  'off',
  'low',
  'medium',
  'high',
  'xhigh',
]

export const BOT_REASONING_META: Record<BotReasoningChoice, {
  label: string
  badge: string
  description: string
}> = {
  default: {
    get label() { return t('默认') },
    badge: '',
    get description() { return t('沿用 CLI / 模型默认思考策略') },
  },
  off: {
    get label() { return t('关闭') },
    get badge() { return t('关闭思考') },
    get description() { return t('关闭深度思考，追求最低延迟与成本') },
  },
  low: {
    get label() { return t('低') },
    get badge() { return t('低思考') },
    get description() { return t('轻量推理，适合简单问答与快速修改') },
  },
  medium: {
    get label() { return t('中') },
    get badge() { return t('中思考') },
    get description() { return t('均衡推理深度与响应速度，适合日常开发') },
  },
  high: {
    get label() { return t('高') },
    get badge() { return t('高思考') },
    get description() { return t('深度推理，适合架构设计与复杂代码修改') },
  },
  xhigh: {
    get label() { return t('极高') },
    get badge() { return t('极高思考') },
    get description() { return t('最高推理预算（xhigh / max），适合疑难排障与严审') },
  },
}

export function getSupportedReasoningEfforts(engine: BotEngine, modelId?: string): readonly BotReasoningChoice[] {
  const cleanModel = modelId?.trim() ?? ''
  switch (engine) {
    case 'claude':
      if (cleanModel === 'claude-haiku-4-5' || cleanModel === 'deepseek-chat') {
        return ['default', 'off', 'low', 'medium', 'high']
      }
      return ['default', 'off', 'low', 'medium', 'high', 'xhigh']
    case 'codex':
      return ['default', 'low', 'medium', 'high', 'xhigh']
    case 'gemini':
      return ['default', 'off', 'low', 'medium', 'high']
    case 'grok':
      return ['default', 'low', 'medium', 'high']
    case 'pi':
    case 'opencode':
    case 'cursor':
    case 'custom':
    default:
      return ['default', 'off', 'low', 'medium', 'high', 'xhigh']
  }
}

export function normalizeReasoningEffortForModel(
  engine: BotEngine,
  modelId: string,
  effort?: BotReasoningEffort,
): BotReasoningEffort | undefined {
  if (!effort) return undefined
  const supported = getSupportedReasoningEfforts(engine, modelId)
  if (supported.includes(effort)) return effort
  if (effort === 'xhigh' && supported.includes('high')) return 'high'
  if (effort === 'off' && supported.includes('low')) return 'low'
  return undefined
}

export function formatReasoningEffortBadge(effort?: BotReasoningEffort): string {
  return effort ? BOT_REASONING_META[effort].badge : ''
}
