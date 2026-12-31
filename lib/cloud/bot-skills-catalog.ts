import { botCapabilities } from '../capabilities/policy'
import { isSlot } from '../orchestration/catalog'
import { t } from '../i18n'
import { VALID_REASONING_EFFORTS } from './bot-model-options'
import type { BotAvatarConfig, BotAvatarCustomDef, BotAvatarMaterial, BotAvatarMood, BotAvatarState, BotConfig, BotCustomSkill, BotReasoningEffort, BotRole } from './types'

const AVATAR_MATS = new Set<BotAvatarMaterial>(['flat', 'glass', 'fluffy'])
const AVATAR_MOODS = new Set<BotAvatarMood>(['neutral', 'happy'])
const AVATAR_STATES = new Set<BotAvatarState>(['idle', 'thinking', 'working', 'waiting', 'blocked', 'done'])

function normalizeAvatarConfig(raw: unknown): BotAvatarConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const s = raw as Record<string, unknown>
  const out: BotAvatarConfig = {}
  if (typeof s.shape === 'string' && s.shape.trim()) out.shape = s.shape.trim()
  if (typeof s.color === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.color.trim())) out.color = s.color.trim()
  if (typeof s.material === 'string' && AVATAR_MATS.has(s.material as BotAvatarMaterial)) out.material = s.material as BotAvatarMaterial
  if (typeof s.mood === 'string' && AVATAR_MOODS.has(s.mood as BotAvatarMood)) out.mood = s.mood as BotAvatarMood
  if (typeof s.state === 'string' && AVATAR_STATES.has(s.state as BotAvatarState)) out.state = s.state as BotAvatarState
  const d = s.customDef && typeof s.customDef === 'object' ? (s.customDef as Record<string, unknown>) : undefined
  const b = d?.body as Record<string, unknown> | undefined
  const e = d?.eyes as Record<string, unknown> | undefined
  if (d?.version === 1 && typeof d.id === 'string' && d.id.trim() && b && typeof b.path === 'string' && b.path.trim()
    && e && typeof e.x === 'number' && typeof e.y === 'number' && typeof e.spacing === 'number') {
    const cleanDef: BotAvatarCustomDef = {
      version: 1,
      id: d.id.trim(),
      ...(typeof d.name === 'string' && d.name.trim() ? { name: d.name.trim() } : {}),
      body: { path: b.path.trim() },
      eyes: { x: e.x, y: e.y, spacing: e.spacing, ...(typeof e.scale === 'number' && Number.isFinite(e.scale) ? { scale: e.scale } : {}) },
    }
    out.customDef = cleanDef
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export interface BuiltinBotSkill {
  id: string
  name: string
  shortName: string
  author: string
  repo: string
  license: 'MIT'
  category: 'planning' | 'frontend' | 'engineering' | 'review'
  recommendedRoles: BotRole[]
  summary: string
  instructions: string
}

export const BUILTIN_BOT_SKILLS: readonly BuiltinBotSkill[] = [
  {
    id: 'oil-ui',
    get name() { return t('Oil UI 设计与视觉审查') },
    shortName: 'Oil UI',
    author: 'oil-oil',
    repo: 'oil-oil/oil-ui',
    license: 'MIT',
    category: 'frontend',
    recommendedRoles: ['coder'],
    get summary() { return t('对齐既有组件库，核对亮暗对比度与微交互细节') },
    instructions: [
      '- **组件一致**：优先使用项目既有 UI 原生组件与默认圆角，不手写替代控件盒。',
      '- **双模对比**：核对亮/暗模式文字与边框对比度（正文 >= 4.5:1，边框 >= 3:1）与移动端无横向溢出。',
      '- **交互手感**：补全悬停、焦点环、空态引导与微动效阻尼，并结合截图与台账验证。',
    ].join('\n'),
  },
  {
    id: 'grill-me',
    get name() { return t('Grill Me 需求深度追问') },
    shortName: 'Grill Me',
    author: 'Matt Pocock',
    repo: 'mattpocock/skills',
    license: 'MIT',
    category: 'planning',
    recommendedRoles: ['planner'],
    get summary() { return t('沿决策树追问模糊边界，动手前消除未决假设') },
    instructions: [
      '- **先查代码**：凡仓库可验证的事实先直接查证，禁止向用户反问已知信息。',
      '- **逐条收敛**：沿决策树逐项追问产品取舍、权限边界与异常恢复，每次给出推荐默认项。',
      '- **明确范围**：动手前敲定「不做什么」清单，消除未决假设。',
    ].join('\n'),
  },
  {
    id: 'to-prd',
    get name() { return t('PRD 规格沉淀') },
    shortName: 'To PRD',
    author: 'Matt Pocock',
    repo: 'mattpocock/skills',
    license: 'MIT',
    category: 'planning',
    recommendedRoles: ['planner'],
    get summary() { return t('将需求收敛为含契约与验收标准的结构化 PRD') },
    instructions: [
      '- **结构清晰**：沉淀问题背景、目标方案、关键模块契约与明确的非目标范围。',
      '- **可验证验收**：输出可逐条勾选的 `Acceptance Criteria` 与边界用例。',
      '- **严禁臆测**：未确认的实现细节以待决项标出，不伪造业务前提。',
    ].join('\n'),
  },
  {
    id: 'prd-to-issues',
    get name() { return t('PRD 纵向任务拆解') },
    shortName: 'PRD → Issues',
    author: 'Matt Pocock',
    repo: 'mattpocock/skills',
    license: 'MIT',
    category: 'planning',
    recommendedRoles: ['planner'],
    get summary() { return t('按可独立交付的纵向切片拆解 Sub-issues') },
    instructions: [
      '- **纵向切片**：按端到端可运行、可验收的切片拆分 Sub-issues，避免交付无法联调的半成品层。',
      '- **标注边界**：每个子任务标明前置依赖、涉及目录范围与独立验证命令。',
    ].join('\n'),
  },
  {
    id: 'tdd',
    get name() { return t('TDD 红绿重构') },
    shortName: 'TDD',
    author: 'Matt Pocock',
    repo: 'mattpocock/skills',
    license: 'MIT',
    category: 'engineering',
    recommendedRoles: ['coder', 'verifier'],
    get summary() { return t('先写失败测试再实现与重构，严守行为边界') },
    instructions: [
      '- **RED**：先基于目标契约编写可复现失败的测试用例。',
      '- **GREEN**：编写刚好通过测试的最小实现，拒绝顺手扩写无关逻辑。',
      '- **REFACTOR**：在测试绿灯保护下去重提炼，保持对外行为稳定。',
    ].join('\n'),
  },
  {
    id: 'pstack-review',
    get name() { return t('PStack 严审与窄 PR 交付') },
    get shortName() { return t('PStack 严审') },
    author: 'Lauren Tan (@poteto)',
    repo: 'poteto/noodle',
    license: 'MIT',
    category: 'review',
    recommendedRoles: ['verifier'],
    get summary() { return t('先跑真实校验再给结论，保持小步窄范围合入') },
    instructions: [
      '- **先看 Why 再审 How**：先核对设计动机是否成立，再审查实现边界与越界修改。',
      '- **实跑校验**：必须实际运行单测、类型检查与构建并核对输出，绝不凭印象断言通过。',
      '- **定位退回**：发现问题附带文件路径、报错定位与复现条件退回。',
    ].join('\n'),
  },
]

const BUILTIN_MAP = new Map(BUILTIN_BOT_SKILLS.map(skill => [skill.id, skill]))

export function findBuiltinSkill(id: string): BuiltinBotSkill | undefined {
  return BUILTIN_MAP.get(id)
}

export function normalizeBotConfig(raw: unknown): BotConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const src = raw as Record<string, unknown>
  const roleLabel = typeof src.roleLabel === 'string' ? src.roleLabel.trim() : ''
  const modelOverride = typeof src.modelOverride === 'string' ? src.modelOverride.trim() : ''
  const rawEffort = typeof src.reasoningEffort === 'string' ? src.reasoningEffort.trim() : ''
  const reasoningEffort = VALID_REASONING_EFFORTS.includes(rawEffort as BotReasoningEffort)
    ? (rawEffort as BotReasoningEffort)
    : undefined
  const customCommand = typeof src.customCommand === 'string' ? src.customCommand.trim() : ''

  const builtinSkillIds: string[] = []
  if (Array.isArray(src.builtinSkillIds)) {
    for (const id of src.builtinSkillIds) {
      if (typeof id === 'string' && BUILTIN_MAP.has(id) && !builtinSkillIds.includes(id)) {
        builtinSkillIds.push(id)
      }
    }
  }

  const customSkills: BotCustomSkill[] = []
  if (Array.isArray(src.customSkills)) {
    const seen = new Set<string>()
    for (let i = 0; i < src.customSkills.length; i++) {
      const item = src.customSkills[i]
      if (!item || typeof item !== 'object') continue
      const row = item as Record<string, unknown>
      const name = typeof row.name === 'string' ? row.name.trim() : ''
      const instructions = typeof row.instructions === 'string' ? row.instructions.trim() : ''
      if (!name || !instructions) continue
      const summary = typeof row.summary === 'string' ? row.summary.trim() : ''
      const rawId = typeof row.id === 'string' ? row.id.trim() : ''
      const id = rawId && !seen.has(rawId) ? rawId : `custom-${i + 1}-${name.slice(0, 8)}`
      seen.add(id)
      const source = row.source === 'markdown' || row.source === 'registry' ? row.source : 'manual'
      const repo = typeof row.repo === 'string' ? row.repo.trim() : ''
      const skillId = typeof row.skillId === 'string' ? row.skillId.trim() : ''
      customSkills.push({
        id,
        name,
        summary,
        instructions,
        source,
        ...(repo ? { repo } : {}),
        ...(skillId ? { skillId } : {}),
      })
    }
  }

  const result: BotConfig = {}
  const capabilities = botCapabilities(src.capabilities)
  if (capabilities.length || (Array.isArray(src.capabilities) && !src.capabilities.length))
    result.capabilities = capabilities
  if (isSlot(src.slotKey)) result.slotKey = src.slotKey
  if (roleLabel) result.roleLabel = roleLabel
  if (modelOverride) result.modelOverride = modelOverride
  if (reasoningEffort) result.reasoningEffort = reasoningEffort
  if (customCommand) result.customCommand = customCommand
  if (builtinSkillIds.length > 0) result.builtinSkillIds = builtinSkillIds
  if (customSkills.length > 0) result.customSkills = customSkills
  const avatar = normalizeAvatarConfig(src.avatar)
  if (avatar) result.avatar = avatar
  return Object.keys(result).length > 0 ? result : undefined
}

export function parseSkillMarkdown(raw: string, fallbackName = ''): Omit<BotCustomSkill, 'id'> {
  const normalized = raw.replace(/\r\n/g, '\n').trim()
  let name = fallbackName.replace(/\.(md|txt)$/i, '').trim()
  let summary = ''
  let body = normalized

  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (fmMatch) {
    const frontmatter = fmMatch[1]
    body = fmMatch[2].trim()
    for (const line of frontmatter.split('\n')) {
      const idx = line.indexOf(':')
      if (idx <= 0) continue
      const key = line.slice(0, idx).trim().toLowerCase()
      const value = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
      if (key === 'name' && value) name = value
      if ((key === 'description' || key === 'summary') && value) summary = value
    }
  }

  if (!name) {
    const heading = body.match(/^#\s+(.+)$/m)
    if (heading) name = heading[1].trim()
  }
  if (!summary && body) {
    const plainLine = body
      .split('\n')
      .map(line => line.trim())
      .find(line => line && !line.startsWith('#') && !line.startsWith('```'))
    if (plainLine) summary = plainLine.slice(0, 88)
  }

  return {
    name: name || t('自定义 Skill'),
    summary,
    instructions: body || normalized,
    source: 'markdown',
  }
}

export function composeBotEffectivePrompt(botPrompt: string, config?: BotConfig): string {
  const sections: string[] = []
  const roleLabel = config?.roleLabel?.trim()
  if (roleLabel) {
    sections.push(`# 角色定位\n${roleLabel}`)
  }
  const base = botPrompt.trim()
  if (base) {
    sections.push(`# 执行规则\n${base}`)
  }
  const skillBlocks: string[] = []
  for (const id of config?.builtinSkillIds ?? []) {
    const skill = findBuiltinSkill(id)
    if (!skill) continue
    skillBlocks.push(`## [${skill.shortName}] ${skill.name}（${skill.repo} · ${skill.license}）\n${skill.instructions}`)
  }
  for (const skill of config?.customSkills ?? []) {
    const tag = skill.source === 'registry'
      ? `skills.sh${skill.repo ? ` · ${skill.repo}` : ''}`
      : skill.source === 'markdown' ? 'SKILL.md' : t('自定义')
    skillBlocks.push(`## [${tag}] ${skill.name}\n${skill.instructions}`)
  }
  if (skillBlocks.length > 0) {
    sections.push(`# 挂载 Skills\n${skillBlocks.join('\n\n')}`)
  }
  return sections.join('\n\n')
}
