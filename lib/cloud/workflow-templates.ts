import { t } from '../i18n'
import { MarkerType } from '@xyflow/react'
import { BOT_ROLE_DEFAULT_PROMPTS } from './bot-prompt-presets'
import type { BotEngine, BotRole, TeamActor, TeamWorkflow, WorkflowEdge, WorkflowNode } from './types'

export const BOT_ROLE_PRESETS: Record<BotRole, {
  label: string
  defaultName: string
  defaultEngine: BotEngine
  description: string
  defaultPrompt: string
}> = {
  planner: {
    get label() { return t('需求分析 Bot') },
    get defaultName() { return t('需求分析 Bot') },
    defaultEngine: 'claude',
    get description() { return t('阅读需求文档与关联仓库上下文，拆解技术方案与 Sub-issues 子任务。') },
    defaultPrompt: BOT_ROLE_DEFAULT_PROMPTS.planner,
  },
  coder: {
    get label() { return t('编码 Bot') },
    get defaultName() { return t('编码 Bot') },
    defaultEngine: 'codex',
    get description() { return t('在隔离 Worktree / 独立副本中按子任务修改代码并整理变更说明。') },
    defaultPrompt: BOT_ROLE_DEFAULT_PROMPTS.coder,
  },
  verifier: {
    get label() { return t('测试验收 Bot') },
    get defaultName() { return t('测试验收 Bot') },
    defaultEngine: 'claude',
    get description() { return t('执行项目默认校验命令（单测/类型检查/构建）并逐条核对验收标准。') },
    defaultPrompt: BOT_ROLE_DEFAULT_PROMPTS.verifier,
  },
  custom: {
    get label() { return t('自定义 Bot') },
    get defaultName() { return t('自定义助手 Bot') },
    defaultEngine: 'codex',
    get description() { return t('按管理员设定的规则与执行引擎处理特定任务节点。') },
    defaultPrompt: BOT_ROLE_DEFAULT_PROMPTS.custom,
  },
}

export const BOT_ENGINE_LABELS: Record<BotEngine, string> = {
  pi: 'Pi',
  codex: 'Codex CLI',
  claude: 'Claude Code',
  opencode: 'OpenCode',
  gemini: 'Gemini CLI',
  antigravity: 'Antigravity CLI',
  cursor: 'Cursor CLI',
  grok: 'xAI Grok API',
  get custom() { return t('自定义 CLI') },
}

export const ROLE_LABELS = {
  get owner() { return t('所有者') },
  get admin() { return t('管理员') },
  get member() { return t('成员') },
} as const

export function sanitizeIssuePrefix(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  return /^[A-Z][A-Z0-9]{0,7}$/.test(cleaned) ? cleaned : 'RM'
}

const STARTER_SKILLS: Record<BotRole, string[]> = {
  planner: ['grill-me', 'prd-to-issues'],
  coder: ['tdd'],
  verifier: ['pstack-review'],
  custom: [],
}

export function buildStarterBots(teamId: number, nextId: () => number, preferredEngine?: BotEngine): TeamActor[] {
  const engine = preferredEngine ?? 'claude'
  const roles: BotRole[] = ['planner', 'coder', 'verifier']
  return roles.map(botRole => {
    const preset = BOT_ROLE_PRESETS[botRole]
    const skills = STARTER_SKILLS[botRole]
    return {
      id: nextId(),
      teamId,
      kind: 'bot',
      displayName: preset.defaultName,
      botRole,
      botEngine: engine,
      botPrompt: preset.defaultPrompt,
      botConfig: skills.length > 0 ? { builtinSkillIds: skills } : undefined,
      triggerMode: 'manual',
      enabled: true,
    }
  })
}

export function buildStarterWorkflow(teamId: number, bots: TeamActor[], id: number, preferredEngine?: BotEngine): TeamWorkflow {
  const fallbackEngine = preferredEngine ?? 'claude'
  const findBot = (role: BotRole) => bots.find(b => b.botRole === role)
  const planner = findBot('planner')
  const coder = findBot('coder')
  const verifier = findBot('verifier')

  const nodes: WorkflowNode[] = [
    {
      id: 'node-trigger',
      type: 'workflowStage',
      deletable: false,
      position: { x: 24, y: 110 },
      data: { kind: 'trigger', title: t('触发条件'), subtitle: t('需求进入 todo 或手动启动'), triggerState: 'todo' },
    },
    {
      id: 'node-planner',
      type: 'workflowStage',
      position: { x: 260, y: 110 },
      data: {
        kind: 'bot',
        title: planner?.displayName ?? t('需求分析 Bot'),
        subtitle: t('拆解技术方案与子任务'),
        botActorId: planner?.id,
        botEngine: planner?.botEngine ?? fallbackEngine,
        botRole: 'planner',
        onPassState: 'in_progress',
      },
    },
    {
      id: 'node-coder',
      type: 'workflowStage',
      position: { x: 510, y: 110 },
      data: {
        kind: 'bot',
        title: coder?.displayName ?? t('编码 Bot'),
        subtitle: t('隔离 Worktree 实现变更'),
        botActorId: coder?.id,
        botEngine: coder?.botEngine ?? fallbackEngine,
        botRole: 'coder',
        onPassState: 'testing',
      },
    },
    {
      id: 'node-verifier',
      type: 'workflowStage',
      position: { x: 760, y: 110 },
      data: {
        kind: 'bot',
        title: verifier?.displayName ?? t('测试验收 Bot'),
        subtitle: t('运行校验命令并核对验收'),
        botActorId: verifier?.id,
        botEngine: verifier?.botEngine ?? fallbackEngine,
        botRole: 'verifier',
        onPassState: 'in_review',
      },
    },
    {
      id: 'node-review',
      type: 'workflowStage',
      position: { x: 1010, y: 110 },
      data: { kind: 'review', title: t('人工审阅与合入'), subtitle: t('确认 Diff / 生成 MR 摘要'), onPassState: 'done' },
    },
  ]

  const edges: WorkflowEdge[] = [
    { id: 'e-t-p', source: 'node-trigger', target: 'node-planner', type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } },
    { id: 'e-p-c', source: 'node-planner', target: 'node-coder', type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } },
    { id: 'e-c-v', source: 'node-coder', target: 'node-verifier', type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed } },
    { id: 'e-v-r', source: 'node-verifier', target: 'node-review', type: 'smoothstep', label: 'PASS', markerEnd: { type: MarkerType.ArrowClosed } },
    { id: 'e-v-c', source: 'node-verifier', target: 'node-coder', type: 'smoothstep', animated: true, label: t('退回修订'), markerEnd: { type: MarkerType.ArrowClosed } },
  ]

  return {
    id,
    teamId,
    name: t('标准研发三段流（拆解 → 编码 → 验收）'),
    description: t('借鉴 OpenBot/OpenClaw 确定性节点编排：拆解写入子任务、编码提交副本、验收未通过自动退回。'),
    isDefault: true,
    enabled: true,
    nodes,
    edges,
  }
}
