import { normalizeReasoningEffortForModel } from '@/lib/cloud/bot-model-options'
import { normalizeBotConfig } from '@/lib/cloud/bot-skills-catalog'
import type { BotBlueprint } from '@/lib/cloud/bot-templates'
import type {
  BotAvatarConfig,
  BotConfig,
  BotCustomSkill,
  BotEngine,
  BotReasoningEffort,
  BotRole,
  BotTriggerMode,
  TeamActor,
} from '@/lib/cloud/types'
import { BOT_ROLE_PRESETS } from '@/lib/cloud/workflow-templates'
import { t } from '@/lib/i18n'

export interface BotStudioDraft {
  capabilities?: BotConfig['capabilities']
  name: string
  roleLabel: string
  botRole: BotRole
  botEngine: BotEngine
  modelOverride: string
  reasoningEffort?: BotReasoningEffort
  customCommand: string
  triggerMode: BotTriggerMode
  prompt: string
  builtinSkillIds: string[]
  customSkills: BotCustomSkill[]
  avatar?: BotAvatarConfig
  slotKey?: BotConfig['slotKey']
}

export interface PolishState {
  botId: number
  loading: boolean
  summary: string
  beforeSnippet: string
  afterPrompt: string
}

export function botToDraft(bot: TeamActor): BotStudioDraft {
  const role: BotRole = bot.botRole ?? 'custom'
  return {
    name: bot.displayName,
    capabilities: bot.botConfig?.capabilities,
    roleLabel: bot.botConfig?.roleLabel ?? '',
    botRole: role,
    botEngine: bot.botEngine ?? 'codex',
    modelOverride: bot.botConfig?.modelOverride ?? '',
    reasoningEffort: bot.botConfig?.reasoningEffort,
    customCommand: bot.botConfig?.customCommand ?? '',
    triggerMode: bot.triggerMode ?? 'manual',
    prompt: bot.botPrompt ?? BOT_ROLE_PRESETS[role].defaultPrompt,
    builtinSkillIds: [...(bot.botConfig?.builtinSkillIds ?? [])],
    customSkills: [...(bot.botConfig?.customSkills ?? [])],
    avatar: bot.botConfig?.avatar ? { ...bot.botConfig.avatar } : undefined,
    slotKey: bot.botConfig?.slotKey,
  }
}

export function blueprintToDraft(bp: BotBlueprint): BotStudioDraft {
  return {
    name: bp.id === 'custom' ? '' : bp.defaultName,
    roleLabel: bp.roleLabel ?? '',
    botRole: bp.botRole,
    botEngine: bp.botEngine,
    modelOverride: '',
    reasoningEffort: undefined,
    customCommand: '',
    triggerMode: 'manual',
    prompt: bp.defaultPrompt,
    builtinSkillIds: [...bp.builtinSkillIds],
    customSkills: [],
    slotKey: bp.slotKey,
  }
}

export function draftToBotConfig(draft: BotStudioDraft): BotConfig | undefined {
  return normalizeBotConfig({
    slotKey: draft.slotKey,
    roleLabel: draft.roleLabel.trim() || undefined,
    modelOverride: draft.modelOverride.trim() || undefined,
    reasoningEffort: normalizeReasoningEffortForModel(draft.botEngine, draft.modelOverride, draft.reasoningEffort),
    customCommand: draft.botEngine === 'custom' ? draft.customCommand.trim() || undefined : undefined,
    builtinSkillIds: draft.builtinSkillIds,
    customSkills: draft.customSkills,
    capabilities: draft.capabilities,
    avatar: draft.avatar,
  })
}

export function isDraftEqual(a: BotStudioDraft, b: BotStudioDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function buildFallbackPolish(draft: BotStudioDraft): {
  summary: string
  beforeSnippet: string
  afterPrompt: string
} {
  const raw = draft.prompt.trim()
  const firstLine = raw.split('\n').find(line => line.trim() && !line.trim().startsWith('#'))?.trim() ?? raw.slice(0, 64)
  const addition = [
    '',
    '## 证据与收敛约束',
    '- 每条结论须附具体文件路径、行号或实跑命令摘要，未经实测统一标为「未验证」。',
    '- 严守单文件 300 行上限与最小化改动，禁止顺手扩写未签署诉求。',
  ].join('\n')
  return {
    summary: t('补充了「源码行号/实测证据」与「最小化改动」收敛红线，降低执行发散风险。'),
    beforeSnippet: firstLine || t('原执行规则'),
    afterPrompt: raw.includes('未验证') ? raw : `${raw}${addition}`,
  }
}
