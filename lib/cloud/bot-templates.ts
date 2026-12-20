import { t } from '../i18n'
import { BOT_BLUEPRINT_DEFAULT_PROMPTS } from './bot-prompt-presets'
import { findBuiltinSkill } from './bot-skills-catalog'
import type { BotConfig, BotEngine, BotRole, TeamActor } from './types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from './workflow-templates'

export const BOT_ENGINE_ORDER: readonly BotEngine[] = [
  'claude',
  'codex',
  'opencode',
  'gemini',
  'antigravity',
  'cursor',
  'grok',
  'custom',
]

export const BOT_ENGINE_META: Record<BotEngine, {
  label: string
  runtime: string
  summary: string
  supportsLocalCli: boolean
  modelPlaceholder: string
}> = {
  claude: {
    label: BOT_ENGINE_LABELS.claude,
    runtime: t('本机 CLI'),
    summary: t('可配置 Anthropic 或兼容网关模型，适合架构拆解、UI 精修与长上下文验收'),
    supportsLocalCli: true,
    modelPlaceholder: t('留空沿用 ~/.claude/settings.json，如 deepseek-chat / kimi-k2'),
  },
  codex: {
    label: BOT_ENGINE_LABELS.codex,
    runtime: t('本机 CLI'),
    summary: t('隔离 Worktree 最小化改码与自动修复，适合高确定性编码交付'),
    supportsLocalCli: true,
    modelPlaceholder: t('留空沿用 ~/.codex/config.toml，如 gpt-5.4 / o3'),
  },
  opencode: {
    label: BOT_ENGINE_LABELS.opencode,
    runtime: t('本机 CLI'),
    summary: t('开源多模型终端 Agent，灵活接入 OpenRouter / DeepSeek / 本地模型'),
    supportsLocalCli: true,
    modelPlaceholder: t('如 openrouter/deepseek/deepseek-r1 或留空沿用默认配置'),
  },
  gemini: {
    label: BOT_ENGINE_LABELS.gemini,
    runtime: t('本机 CLI'),
    summary: t('超长上下文与多模态理解，适合大型仓库检索与方案梳理'),
    supportsLocalCli: true,
    modelPlaceholder: t('如 gemini-2.5-pro 或留空沿用本机配置'),
  },
  antigravity: {
    label: BOT_ENGINE_LABELS.antigravity,
    runtime: t('本机 CLI'),
    summary: t('Google Antigravity 代理终端（agy），支持工作区编排与深度编码'),
    supportsLocalCli: true,
    modelPlaceholder: t('如 gemini-3-pro 或留空沿用 ~/.gemini/antigravity-cli/settings.json'),
  },
  cursor: {
    label: BOT_ENGINE_LABELS.cursor,
    runtime: t('本机 CLI'),
    summary: t('协同 Cursor CLI / Agent 规则，沿用项目编辑器上下文完成任务'),
    supportsLocalCli: true,
    modelPlaceholder: t('如 claude-4-sonnet / gpt-5（沿用 Cursor 配置）'),
  },
  grok: {
    label: BOT_ENGINE_LABELS.grok,
    runtime: t('云端 API'),
    summary: t('云端高速推理，适合轻量需求梳理、拆单与快速问答'),
    supportsLocalCli: false,
    modelPlaceholder: t('如 grok-4 / grok-3-fast（选填）'),
  },
  custom: {
    label: BOT_ENGINE_LABELS.custom,
    runtime: t('自定义命令'),
    summary: t('接入 Aider、Goose 或团队内部脚本等任意无头 CLI 执行器'),
    supportsLocalCli: true,
    modelPlaceholder: t('传递给自定义命令的模型或 Profile 标识（选填）'),
  },
}

export interface BotModelOption {
  value: string
  label: string
  tag?: string
}

export const BOT_ENGINE_MODELS: Record<BotEngine, readonly BotModelOption[]> = {
  claude: [
    { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', tag: t('均衡') },
    { value: 'claude-opus-4-6', label: 'Claude Opus 4.6', tag: t('深度推理') },
    { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', tag: t('轻量') },
    { value: 'deepseek-chat', label: 'DeepSeek Chat', tag: t('兼容网关') },
    { value: 'deepseek-reasoner', label: 'DeepSeek R1', tag: t('兼容网关') },
    { value: 'kimi-k2', label: 'Kimi K2', tag: t('兼容网关') },
    { value: 'glm-4.7', label: 'GLM 4.7', tag: t('兼容网关') },
    { value: 'MiniMax-M2.5', label: 'MiniMax M2.5', tag: t('兼容网关') },
  ],
  codex: [
    { value: 'gpt-5.4', label: 'GPT-5.4', tag: t('旗舰') },
    { value: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', tag: t('编码') },
    { value: 'o3', label: 'o3', tag: t('推理') },
    { value: 'o4-mini', label: 'o4-mini', tag: t('快速') },
  ],
  opencode: [
    { value: 'anthropic/claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
    { value: 'openai/gpt-5.4', label: 'GPT-5.4' },
    { value: 'deepseek/deepseek-reasoner', label: 'DeepSeek R1' },
    { value: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { value: 'moonshot/kimi-k2', label: 'Kimi K2' },
  ],
  gemini: [
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', tag: t('长上下文') },
    { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', tag: t('快速') },
  ],
  antigravity: [
    { value: 'gemini-3-pro', label: 'Gemini 3 Pro', tag: t('旗舰') },
    { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', tag: t('均衡') },
    { value: 'claude-opus-4-6', label: 'Claude Opus 4.6', tag: t('深度推理') },
  ],
  cursor: [
    { value: 'claude-4-sonnet', label: 'Claude 4 Sonnet' },
    { value: 'gpt-5', label: 'GPT-5' },
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  ],
  grok: [
    { value: 'grok-4', label: 'Grok 4', tag: t('主力') },
    { value: 'grok-3', label: 'Grok 3' },
    { value: 'grok-3-mini', label: 'Grok 3 Mini', tag: t('轻量') },
  ],
  custom: [],
}

export interface BotBlueprint {
  id: string
  label: string
  defaultName: string
  botRole: BotRole
  roleLabel?: string
  botEngine: BotEngine
  builtinSkillIds: string[]
  defaultPrompt: string
}

export const BOT_BLUEPRINTS: readonly BotBlueprint[] = [
  {
    id: 'planner',
    label: t('需求分析'),
    defaultName: t('需求分析 Bot'),
    botRole: 'planner',
    roleLabel: t('需求分析与拆解'),
    botEngine: 'claude',
    builtinSkillIds: ['grill-me', 'prd-to-issues'],
    defaultPrompt: BOT_ROLE_PRESETS.planner.defaultPrompt,
  },
  {
    id: 'frontend-ui',
    label: t('UI 精修'),
    defaultName: t('前端 UI 精修 Bot'),
    botRole: 'coder',
    roleLabel: t('前端 UI / 动效精修'),
    botEngine: 'claude',
    builtinSkillIds: ['oil-ui'],
    defaultPrompt: BOT_BLUEPRINT_DEFAULT_PROMPTS.frontendUi,
  },
  {
    id: 'coder',
    label: t('编码实现'),
    defaultName: t('编码 Bot'),
    botRole: 'coder',
    roleLabel: t('全栈编码实现'),
    botEngine: 'codex',
    builtinSkillIds: ['tdd'],
    defaultPrompt: BOT_ROLE_PRESETS.coder.defaultPrompt,
  },
  {
    id: 'verifier',
    label: t('测试验收'),
    defaultName: t('测试验收 Bot'),
    botRole: 'verifier',
    roleLabel: t('严审与测试验收'),
    botEngine: 'claude',
    builtinSkillIds: ['pstack-review'],
    defaultPrompt: BOT_ROLE_PRESETS.verifier.defaultPrompt,
  },
  {
    id: 'spec-writer',
    label: t('PRD 规格'),
    defaultName: t('PRD 规格 Bot'),
    botRole: 'planner',
    roleLabel: t('需求深挖与 PRD'),
    botEngine: 'grok',
    builtinSkillIds: ['grill-me', 'to-prd'],
    defaultPrompt: BOT_BLUEPRINT_DEFAULT_PROMPTS.specWriter,
  },
  {
    id: 'custom',
    label: t('空白自定义'),
    defaultName: t('自定义助手 Bot'),
    botRole: 'custom',
    roleLabel: t('自定义助手'),
    botEngine: 'opencode',
    builtinSkillIds: [],
    defaultPrompt: BOT_ROLE_PRESETS.custom.defaultPrompt,
  },
]

export function getBotRoleDisplay(bot: Pick<TeamActor, 'botRole' | 'botConfig'>): string {
  const customLabel = bot.botConfig?.roleLabel?.trim()
  if (customLabel) return customLabel
  const role = bot.botRole ?? 'custom'
  return BOT_ROLE_PRESETS[role]?.label ?? BOT_ROLE_PRESETS.custom.label
}

export function getBotSkillNames(config?: BotConfig): string[] {
  if (!config) return []
  const names: string[] = []
  for (const id of config.builtinSkillIds ?? []) {
    const skill = findBuiltinSkill(id)
    if (skill) names.push(skill.shortName)
  }
  for (const custom of config.customSkills ?? []) {
    if (custom.name.trim()) names.push(custom.name.trim())
  }
  return names
}
