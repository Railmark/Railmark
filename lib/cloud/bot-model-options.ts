import type { BotEngine, BotReasoningEffort } from './types'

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
    label: '默认',
    badge: '',
    description: '沿用 CLI / 模型默认思考策略',
  },
  off: {
    label: '关闭',
    badge: '关闭思考',
    description: '关闭深度思考，追求最低延迟与成本',
  },
  low: {
    label: '低',
    badge: '低思考',
    description: '轻量推理，适合简单问答与快速修改',
  },
  medium: {
    label: '中',
    badge: '中思考',
    description: '均衡推理深度与响应速度，适合日常开发',
  },
  high: {
    label: '高',
    badge: '高思考',
    description: '深度推理，适合架构设计与复杂代码修改',
  },
  xhigh: {
    label: '极高',
    badge: '极高思考',
    description: '最高推理预算（xhigh / max），适合疑难排障与严审',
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
