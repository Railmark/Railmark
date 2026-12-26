'use client'

import { t } from './i18n'
import { Channel } from 'mygo-runtime'
import { BOT_BLUEPRINT_DEFAULT_PROMPTS, BOT_ROLE_DEFAULT_PROMPTS, composeStructuredGoalPrompt } from './cloud/bot-prompt-presets'
import { BUILTIN_BOT_SKILLS } from './cloud/bot-skills-catalog'
import { BOT_BLUEPRINTS } from './cloud/bot-templates'
import { isDesktopRuntime } from './cloud/runtime'
import type { BotEngine, BotRole, BotTriggerMode } from './cloud/types'
import { BOT_ENGINE_LABELS } from './cloud/workflow-templates'
import { Automation } from './mygo-automation'
import type { BotDraft, BotRunnerInfo, DirectProviderStatus } from './mygo-automation'

export interface BotRunnerSnapshot {
  refresh?: () => Promise<void>
  runtime: 'desktop' | 'web'
  runners: BotRunnerInfo[]
  directProviders?: DirectProviderStatus[]
}

export async function detectBotRunnersClient(): Promise<BotRunnerSnapshot> {
  if (!isDesktopRuntime()) {
    return { runtime: 'web', runners: [], directProviders: [] }
  }
  try {
    const [runners, directProviders] = await Promise.all([
      Automation.detectBotRunners(),
      Automation.directProviders().catch(() => [] as DirectProviderStatus[]),
    ])
    return { runtime: 'desktop', runners, directProviders }
  } catch {
    return { runtime: 'desktop', runners: [], directProviders: [] }
  }
}

export async function generateBotDraftClient(
  params: {
    provider: string
    modelOverride?: string
    goal: string
    currentName?: string
    currentPrompt?: string
    runners: BotRunnerInfo[]
    directProviders?: DirectProviderStatus[]
  },
  onProgress?: (message: string) => void,
): Promise<{ draft: BotDraft; via: 'cli' | 'direct' | 'offline'; providerLabel: string }> {
  const goal = params.goal.trim()
  if (!goal) {
    throw new Error(t('请先输入一句话描述你希望这个 Bot 承担的职责'))
  }

  const isDirect = params.provider.startsWith('api:')
  const directId = isDirect ? params.provider.slice(4) : ''
  const matchedDirect = isDirect ? params.directProviders?.find(d => d.id === directId && d.configured) : undefined
  const matchedRunner = !isDirect ? params.runners.find(r => r.id === params.provider) : undefined
  if (isDesktopRuntime() && params.provider !== 'offline' && (matchedDirect || (matchedRunner?.available && matchedRunner.canAssist))) {
    const channel = new Channel<string>(message => {
      if (message) onProgress?.(message)
    })
    try {
      const draft = await Automation.generateBotDraft(
        {
          provider: params.provider,
          modelOverride: params.modelOverride?.trim() ?? '',
          goal,
          currentName: params.currentName?.trim() ?? '',
          currentPrompt: params.currentPrompt?.trim() ?? '',
          availableSkills: BUILTIN_BOT_SKILLS.map(skill => skill.id),
        },
        channel,
      )
      const label = matchedDirect
        ? t('直连 {0}', matchedDirect.label)
        : (BOT_ENGINE_LABELS[params.provider as BotEngine] ?? params.provider)
      return { draft, via: matchedDirect ? 'direct' : 'cli', providerLabel: label }
    } finally {
      channel.close()
    }
  }

  onProgress?.(t('正在结合内置技能库智能合成草案…'))
  const draft = synthesizeOfflineDraft(goal, params.currentPrompt)
  return { draft, via: 'offline', providerLabel: t('离线智能推演') }
}

function synthesizeOfflineDraft(goal: string, currentPrompt?: string): BotDraft {
  const lower = goal.toLowerCase()
  const isFrontend = /ui|ux|前端|样式|动效|视觉|react|vue|css|界面|设计/.test(lower)
  const isPrd = /prd|规格|需求文档|产品|澄清|追问|grill/.test(lower)
  const isPlanner = isPrd || /拆解|规划|架构|方案|issue|子任务/.test(lower)
  const isVerifier = /验收|审查|review|测试|质检|安全|审计|pstack|pr/.test(lower)
  const isAuto = /自动|触发|流转|监听/.test(lower)
  const triggerMode: BotTriggerMode = isAuto ? 'auto' : 'manual'

  if (isFrontend) {
    return {
      displayName: t('前端 UI 精修 Bot'),
      botRole: 'coder',
      roleLabel: t('前端 UI / 动效精修'),
      botEngine: 'claude',
      triggerMode,
      skillIds: ['oil-ui'],
      botPrompt: composeStructuredGoalPrompt(goal, BOT_BLUEPRINT_DEFAULT_PROMPTS.frontendUi),
      rationale: t('识别到前端界面与动效诉求，推荐 Claude Code 并挂载 Oil UI 技能。'),
    }
  }

  if (isPrd) {
    return {
      displayName: t('需求深挖与 PRD Bot'),
      botRole: 'planner',
      roleLabel: t('需求深挖与规格'),
      botEngine: 'claude',
      triggerMode,
      skillIds: ['grill-me', 'to-prd'],
      botPrompt: composeStructuredGoalPrompt(goal, BOT_BLUEPRINT_DEFAULT_PROMPTS.specWriter),
      rationale: t('识别到需求澄清与规格沉淀诉求，组合 Grill Me + To PRD 技能。'),
    }
  }

  if (isPlanner) {
    const bp = BOT_BLUEPRINTS.find(item => item.id === 'planner')!
    return {
      displayName: bp.defaultName,
      botRole: 'planner',
      roleLabel: t('需求分析与纵向拆解'),
      botEngine: 'claude',
      triggerMode,
      skillIds: ['grill-me', 'prd-to-issues'],
      botPrompt: composeStructuredGoalPrompt(goal, BOT_ROLE_DEFAULT_PROMPTS.planner),
      rationale: t('识别到方案分析与拆解诉求，挂载 Grill Me 与 PRD → Issues。'),
    }
  }

  if (isVerifier) {
    const isSecurity = /安全|漏洞|审计/.test(lower)
    return {
      displayName: isSecurity ? t('安全与验收审计 Bot') : t('严审与验收 Bot'),
      botRole: 'verifier',
      roleLabel: isSecurity ? t('安全审计与严审') : t('严审与测试验收'),
      botEngine: 'claude',
      triggerMode,
      skillIds: ['pstack-review', ...(lower.includes('tdd') || lower.includes('单测') ? ['tdd'] : [])],
      botPrompt: composeStructuredGoalPrompt(goal, BOT_ROLE_DEFAULT_PROMPTS.verifier),
      rationale: t('识别到验证与审查诉求，挂载 PStack 严审以强化真实校验闭环。'),
    }
  }

  const isCoder = /编码|开发|重构|实现|修复|bug|tdd|后端|接口|go|ts/.test(lower)
  if (isCoder) {
    return {
      displayName: t('专项编码交付 Bot'),
      botRole: 'coder',
      roleLabel: t('编码实现与测试'),
      botEngine: 'codex',
      triggerMode,
      skillIds: ['tdd'],
      botPrompt: composeStructuredGoalPrompt(goal, BOT_ROLE_DEFAULT_PROMPTS.coder),
      rationale: t('识别到工程实现诉求，推荐 Codex CLI + TDD 技能保证修改收敛。'),
    }
  }

  const role: BotRole = 'custom'
  return {
    displayName: t('专项协作者 Bot'),
    botRole: role,
    roleLabel: goal.slice(0, 12),
    botEngine: 'opencode',
    triggerMode,
    skillIds: [],
    botPrompt: currentPrompt?.trim()
      ? `${currentPrompt.trim()}\n\n## 补充职责\n- ${goal}`
      : composeStructuredGoalPrompt(goal, BOT_ROLE_DEFAULT_PROMPTS.custom),
    rationale: t('已根据你的描述生成开放式自定义角色与规则草案。'),
  }
}
