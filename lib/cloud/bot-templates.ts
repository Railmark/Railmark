import { catalog, slots, type Slot } from '../orchestration/catalog'
import { t } from '../i18n'
import { BOT_BLUEPRINT_DEFAULT_PROMPTS } from './bot-prompt-presets'
import { findBuiltinSkill } from './bot-skills-catalog'
import type { BotConfig, BotEngine, BotRole, TeamActor } from './types'
import { BOT_ENGINE_LABELS, BOT_ROLE_PRESETS } from './workflow-templates'

export const BOT_ENGINE_ORDER: readonly BotEngine[] = [
  'claude',
  'codex',
  'pi',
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
    get runtime() { return t('本机 CLI') },
    get summary() { return t('可配置 Anthropic 或兼容网关模型，适合架构拆解、UI 精修与长上下文验收') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('留空沿用 ~/.claude/settings.json，如 deepseek-chat / kimi-k2') },
  },
  codex: {
    label: BOT_ENGINE_LABELS.codex,
    get runtime() { return t('本机 CLI') },
    get summary() { return t('隔离 Worktree 最小化变更与自动修复，适合高确定性编码交付') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('留空沿用 ~/.codex/config.toml，如 gpt-5.4 / o3') },
  },
  pi: {
    label: 'Pi',
    get runtime() { return t('本机 CLI') },
    get summary() { return t('多模型开源编码代理，通过 RPC 流式输出工具调用与思考过程') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('输入 provider/model，例如 anthropic/claude-sonnet-4-6') },
  },
  opencode: {
    label: BOT_ENGINE_LABELS.opencode,
    get runtime() { return t('本机 CLI') },
    get summary() { return t('开源多模型终端 Agent，灵活接入 OpenRouter / DeepSeek / 本地模型') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('如 openrouter/deepseek/deepseek-r1 或留空沿用默认配置') },
  },
  gemini: {
    label: BOT_ENGINE_LABELS.gemini,
    get runtime() { return t('本机 CLI') },
    get summary() { return t('超长上下文与多模态理解，适合大型仓库检索与方案梳理') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('如 gemini-2.5-pro 或留空沿用本机配置') },
  },
  antigravity: {
    label: BOT_ENGINE_LABELS.antigravity,
    get runtime() { return t('本机 CLI') },
    get summary() { return t('Google Antigravity 代理终端（agy），支持工作区编排与深度编码') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('如 gemini-3-pro 或留空沿用 ~/.gemini/antigravity-cli/settings.json') },
  },
  cursor: {
    label: BOT_ENGINE_LABELS.cursor,
    get runtime() { return t('本机 CLI') },
    get summary() { return t('协同 Cursor CLI / Agent 规则，沿用项目编辑器上下文完成任务') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('如 claude-4-sonnet / gpt-5（沿用 Cursor 配置）') },
  },
  grok: {
    label: BOT_ENGINE_LABELS.grok,
    get runtime() { return t('云端 API') },
    get summary() { return t('云端高速推理，适合轻量需求梳理、任务拆解与快速问答') },
    supportsLocalCli: false,
    get modelPlaceholder() { return t('如 grok-4 / grok-3-fast（选填）') },
  },
  custom: {
    label: BOT_ENGINE_LABELS.custom,
    get runtime() { return t('自定义命令') },
    get summary() { return t('接入 Aider、Goose 或团队内部脚本等任意无头 CLI 执行器') },
    supportsLocalCli: true,
    get modelPlaceholder() { return t('传递给自定义命令的模型或 Profile 标识（选填）') },
  },
}

export interface BotModelOption {
  value: string
  label: string
  tag?: string
}

export const BOT_ENGINE_MODELS: Record<BotEngine, readonly BotModelOption[]> = {
  claude: [
    { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', get tag() { return t('均衡') } },
    { value: 'claude-opus-4-6', label: 'Claude Opus 4.6', get tag() { return t('深度推理') } },
    { value: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', get tag() { return t('轻量') } },
    { value: 'deepseek-chat', label: 'DeepSeek Chat', get tag() { return t('兼容网关') } },
    { value: 'deepseek-reasoner', label: 'DeepSeek R1', get tag() { return t('兼容网关') } },
    { value: 'kimi-k2', label: 'Kimi K2', get tag() { return t('兼容网关') } },
    { value: 'glm-4.7', label: 'GLM 4.7', get tag() { return t('兼容网关') } },
    { value: 'MiniMax-M2.5', label: 'MiniMax M2.5', get tag() { return t('兼容网关') } },
  ],
  codex: [
    { value: 'gpt-5.4', label: 'GPT-5.4', get tag() { return t('旗舰') } },
    { value: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', get tag() { return t('编码') } },
    { value: 'o3', label: 'o3', get tag() { return t('推理') } },
    { value: 'o4-mini', label: 'o4-mini', get tag() { return t('快速') } },
  ],
  pi: ['anthropic/claude-sonnet-4-6', 'openai/gpt-5.4', 'google/gemini-2.5-pro',
    'deepseek/deepseek-reasoner', 'openrouter/anthropic/claude-sonnet-4-6'].map(value => ({ value, label: value })),
  opencode: [
    { value: 'anthropic/claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
    { value: 'openai/gpt-5.4', label: 'GPT-5.4' },
    { value: 'deepseek/deepseek-reasoner', label: 'DeepSeek R1' },
    { value: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
    { value: 'moonshot/kimi-k2', label: 'Kimi K2' },
  ],
  gemini: [
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', get tag() { return t('长上下文') } },
    { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', get tag() { return t('快速') } },
  ],
  antigravity: [
    { value: 'gemini-3-pro', label: 'Gemini 3 Pro', get tag() { return t('旗舰') } },
    { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', get tag() { return t('均衡') } },
    { value: 'claude-opus-4-6', label: 'Claude Opus 4.6', get tag() { return t('深度推理') } },
  ],
  cursor: [
    { value: 'claude-4-sonnet', label: 'Claude 4 Sonnet' },
    { value: 'gpt-5', label: 'GPT-5' },
    { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  ],
  grok: [
    { value: 'grok-4', label: 'Grok 4', get tag() { return t('主力') } },
    { value: 'grok-3', label: 'Grok 3' },
    { value: 'grok-3-mini', label: 'Grok 3 Mini', get tag() { return t('轻量') } },
  ],
  custom: [],
}

export interface BotBlueprint {
  slotKey?: Slot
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
    get label() { return t('需求分析') },
    get defaultName() { return t('需求分析 Bot') },
    botRole: 'planner',
    get roleLabel() { return t('需求分析与拆解') },
    botEngine: 'claude',
    builtinSkillIds: ['grill-me', 'prd-to-issues'],
    defaultPrompt: BOT_ROLE_PRESETS.planner.defaultPrompt,
  },
  {
    id: 'frontend-ui',
    get label() { return t('UI 精修') },
    get defaultName() { return t('前端 UI 精修 Bot') },
    botRole: 'coder',
    get roleLabel() { return t('前端 UI / 动效精修') },
    botEngine: 'claude',
    builtinSkillIds: ['oil-ui'],
    defaultPrompt: BOT_BLUEPRINT_DEFAULT_PROMPTS.frontendUi,
  },
  {
    id: 'coder',
    get label() { return t('编码实现') },
    get defaultName() { return t('编码 Bot') },
    botRole: 'coder',
    get roleLabel() { return t('全栈编码实现') },
    botEngine: 'codex',
    builtinSkillIds: ['tdd'],
    defaultPrompt: BOT_ROLE_PRESETS.coder.defaultPrompt,
  },
  {
    id: 'verifier',
    get label() { return t('测试验收') },
    get defaultName() { return t('测试验收 Bot') },
    botRole: 'verifier',
    get roleLabel() { return t('严审与测试验收') },
    botEngine: 'claude',
    builtinSkillIds: ['pstack-review'],
    defaultPrompt: BOT_ROLE_PRESETS.verifier.defaultPrompt,
  },
  {
    id: 'spec-writer',
    get label() { return t('PRD 规格') },
    get defaultName() { return t('PRD 规格 Bot') },
    botRole: 'planner',
    get roleLabel() { return t('需求深挖与 PRD') },
    botEngine: 'grok',
    builtinSkillIds: ['grill-me', 'to-prd'],
    defaultPrompt: BOT_BLUEPRINT_DEFAULT_PROMPTS.specWriter,
  },
  ...slots.map((slotKey): BotBlueprint => ({
    ...catalog[slotKey],
    slotKey,
    id: 'slot-' + slotKey,
    defaultName: catalog[slotKey].label,
    roleLabel: catalog[slotKey].label,
    botEngine: 'codex',
  })),
  {
    id: 'custom',
    get label() { return t('空白自定义') },
    get defaultName() { return t('自定义助手 Bot') },
    botRole: 'custom',
    get roleLabel() { return t('自定义助手') },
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
