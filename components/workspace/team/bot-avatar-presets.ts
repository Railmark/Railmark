import { examples, renderAvatarSvg, validateAvatar, type AvatarDefinition } from 'open-bot-avatar'
import { t } from '@/lib/i18n'
import type {
  BotAvatarConfig,
  BotAvatarCustomDef,
  BotAvatarMaterial,
  BotAvatarMood,
  BotAvatarState,
  BotRole,
} from '@/lib/cloud/types'

export interface BotAvatarSeed {
  id?: number
  name?: string
  role?: BotRole
  slotKey?: string
}

export interface BotAvatarShapeOption {
  id: string
  label: string
  def: AvatarDefinition
}

const BUILTIN_LABELS: Record<string, () => string> = {
  chat: () => t('对话泡'),
  controller: () => t('控制器'),
  lightbulb: () => t('探照灯'),
  mug: () => t('马克杯'),
  sprout: () => t('新芽'),
  barbell: () => t('杠铃'),
  'watering-can': () => t('浇花壶'),
}

const BUILTIN_ORDER = ['chat', 'controller', 'lightbulb', 'mug', 'sprout', 'barbell', 'watering-can'] as const

function pickCleanDef(src: AvatarDefinition): AvatarDefinition {
  return {
    version: 1,
    id: src.id,
    name: src.name,
    body: { path: src.body.path },
    eyes: { x: src.eyes.x, y: src.eyes.y, spacing: src.eyes.spacing, scale: src.eyes.scale },
  }
}

const CUSTOM_DEFS: readonly { id: string; getLabel: () => string; def: AvatarDefinition }[] = [
  {
    id: 'visor',
    getLabel: () => t('棱镜球'),
    def: {
      version: 1,
      id: 'visor',
      name: 'Visor',
      body: { path: 'M50 15C72 15 87 29 87 50C87 71 72 85 50 85C28 85 13 71 13 50C13 29 28 15 50 15Z' },
      eyes: { x: 50, y: 48, spacing: 18, scale: 1.2 },
    },
  },
  {
    id: 'prism',
    getLabel: () => t('拓扑块'),
    def: {
      version: 1,
      id: 'prism',
      name: 'Prism',
      body: { path: 'M30 16H70C80 16 86 22 86 32V68C86 78 80 84 70 84H30C20 84 14 78 14 68V32C14 22 20 16 30 16Z' },
      eyes: { x: 50, y: 48, spacing: 17, scale: 1.2 },
    },
  },
  {
    id: 'shield',
    getLabel: () => t('护栏盾'),
    def: {
      version: 1,
      id: 'shield',
      name: 'Shield',
      body: { path: 'M50 12L82 24V50C82 70 68 83 50 90C32 83 18 70 18 50V24Z' },
      eyes: { x: 50, y: 46, spacing: 16, scale: 1.15 },
    },
  },
  {
    id: 'cylinder',
    getLabel: () => t('数据柱'),
    def: {
      version: 1,
      id: 'cylinder',
      name: 'Cylinder',
      body: { path: 'M20 28C20 19 33 14 50 14C67 14 80 19 80 28V72C80 81 67 86 50 86C33 86 20 81 20 72Z' },
      eyes: { x: 50, y: 52, spacing: 16, scale: 1.15 },
    },
  },
]

const exampleById = new Map(examples.map(ex => [ex.id, ex]))

export const BOT_AVATAR_SHAPES: readonly BotAvatarShapeOption[] = [
  ...BUILTIN_ORDER.flatMap(id => {
    const ex = exampleById.get(id)
    if (!ex) return []
    return [{ id: ex.id, get label() { return BUILTIN_LABELS[id]?.() ?? ex.name }, def: pickCleanDef(ex) }]
  }),
  ...CUSTOM_DEFS.map(item => ({
    id: item.id,
    get label() { return item.getLabel() },
    def: item.def,
  })),
]

export const BOT_AVATAR_PALETTE: readonly string[] = [
  '#7c8cff',
  '#38bdf8',
  '#34d399',
  '#f59e0b',
  '#fb7185',
  '#2dd4bf',
  '#c084fc',
  '#a3e635',
  '#60a5fa',
  '#f97316',
]

export const BOT_AVATAR_MATERIALS: readonly { id: BotAvatarMaterial; label: string }[] = [
  { id: 'flat', get label() { return t('扁平') } },
  { id: 'glass', get label() { return t('玻璃') } },
  { id: 'fluffy', get label() { return t('绒毛') } },
]

export const BOT_AVATAR_STATES: readonly { id: BotAvatarState; label: string }[] = [
  { id: 'idle', get label() { return t('呼吸') } },
  { id: 'working', get label() { return t('专注') } },
  { id: 'thinking', get label() { return t('思考') } },
  { id: 'waiting', get label() { return t('等待') } },
  { id: 'blocked', get label() { return t('受阻') } },
  { id: 'done', get label() { return t('庆祝') } },
]

const ROLE_DEFAULTS: Record<BotRole, { shapes: string[]; colors: string[]; material: BotAvatarMaterial; mood: BotAvatarMood }> = {
  planner: { shapes: ['chat', 'visor'], colors: ['#7c8cff', '#38bdf8', '#60a5fa'], material: 'flat', mood: 'neutral' },
  coder: { shapes: ['controller', 'sprout'], colors: ['#34d399', '#f59e0b', '#f97316'], material: 'flat', mood: 'neutral' },
  verifier: { shapes: ['lightbulb', 'shield'], colors: ['#fb7185', '#2dd4bf', '#34d399'], material: 'flat', mood: 'happy' },
  custom: { shapes: ['prism', 'mug', 'cylinder', 'watering-can'], colors: ['#f59e0b', '#c084fc', '#a3e635', '#38bdf8'], material: 'flat', mood: 'neutral' },
}

function hashSeed(seed?: BotAvatarSeed): number {
  if (!seed) return 0
  if (typeof seed.id === 'number' && Number.isFinite(seed.id) && seed.id >= 0) return seed.id
  const text = `${seed.slotKey ?? ''}:${seed.name ?? ''}:${seed.role ?? ''}`
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0
  return h
}

export function resolveBotAvatar(
  avatar?: BotAvatarConfig,
  seed?: BotAvatarSeed,
): Required<Omit<BotAvatarConfig, 'customDef'>> & { customDef?: BotAvatarCustomDef } {
  const role: BotRole = seed?.role ?? 'custom'
  const preset = ROLE_DEFAULTS[role] ?? ROLE_DEFAULTS.custom
  const h = hashSeed(seed)
  const defaultShape = preset.shapes[h % preset.shapes.length] ?? 'chat'
  const defaultColor = preset.colors[h % preset.colors.length] ?? BOT_AVATAR_PALETTE[0]
  return {
    shape: avatar?.shape && BOT_AVATAR_SHAPES.some(s => s.id === avatar.shape) ? avatar.shape : defaultShape,
    color: avatar?.color && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(avatar.color) ? avatar.color : defaultColor,
    material: avatar?.material ?? preset.material,
    mood: avatar?.mood ?? preset.mood,
    state: avatar?.state ?? 'idle',
    ...(avatar?.customDef ? { customDef: avatar.customDef } : {}),
  }
}

export function getRestingAvatarState(enabled: boolean, state?: BotAvatarState): BotAvatarState {
  if (!enabled) return 'waiting'
  if (state === 'working' || state === 'waiting' || state === 'done') return state
  return 'idle'
}

export function getAvatarEyeColor(material: BotAvatarMaterial, isDark: boolean): string {
  if (material === 'glass') return isDark ? '#f3f4f7' : '#141720'
  return '#111318'
}

export function toAvatarDefinition(shapeId: string, customDef?: BotAvatarCustomDef): AvatarDefinition {
  if (customDef) {
    const candidate = {
      version: 1 as const,
      id: customDef.id,
      name: customDef.name?.trim() || customDef.id,
      body: { path: customDef.body.path },
      eyes: {
        x: customDef.eyes.x,
        y: customDef.eyes.y,
        spacing: customDef.eyes.spacing,
        scale: customDef.eyes.scale ?? 1.1,
      },
    }
    const checked = validateAvatar(candidate)
    if (checked.ok) return checked.value
  }
  return BOT_AVATAR_SHAPES.find(item => item.id === shapeId)?.def ?? BOT_AVATAR_SHAPES[0].def
}

export function renderBotStaticSvg(
  avatar: BotAvatarConfig | undefined,
  seed: BotAvatarSeed | undefined,
  isDark: boolean,
  size = 30,
  stateOverride?: BotAvatarState,
): string {
  const resolved = resolveBotAvatar(avatar, seed)
  const def = toAvatarDefinition(resolved.shape, resolved.customDef)
  try {
    return renderAvatarSvg(def, {
      color: resolved.color,
      eyeColor: getAvatarEyeColor('flat', isDark),
      depth: 6,
      state: stateOverride ?? resolved.state,
      mood: resolved.mood,
      time: 0.8,
      size,
    })
  } catch {
    return ''
  }
}

export function validateCustomAvatarJson(raw: string):
  | { ok: true; value: BotAvatarCustomDef }
  | { ok: false; errors: string[] } {
  if (!raw.trim()) {
    return { ok: false, errors: [t('请输入 open-bot-avatar JSON 定义')] }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : t('JSON 语法错误')] }
  }
  const checked = validateAvatar(parsed)
  if (!checked.ok) {
    return { ok: false, errors: checked.errors }
  }
  return {
    ok: true,
    value: {
      version: 1,
      id: checked.value.id,
      name: checked.value.name,
      body: { path: checked.value.body.path },
      eyes: {
        x: checked.value.eyes.x,
        y: checked.value.eyes.y,
        spacing: checked.value.eyes.spacing,
        scale: checked.value.eyes.scale,
      },
    },
  }
}
