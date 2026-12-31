import type { TeamActor } from '../cloud/types'
import type { NodePolicy } from '../collab/node-settings'
import { t } from '../i18n'

// This list only covers additional local tools. Repository access continues to
// require its signed workflow and is never granted by editing a Bot.
export const capabilityIds = ['web.read', 'web.interact', 'db.read', 'desktop.observe', 'desktop.interact'] as const
export type CapabilityId = typeof capabilityIds[number]
export type BotCapability = { capability: CapabilityId, target: string }
export type NodeCapability = BotCapability & { required: boolean }
export const maxCapabilities = 32

export function capabilityLabel(id: CapabilityId) {
  switch (id) {
    case 'web.read': return t('网页读取')
    case 'web.interact': return t('网页操作')
    case 'db.read': return t('数据库只读')
    case 'desktop.observe': return t('窗口观察')
    case 'desktop.interact': return t('窗口操作')
  }
}

export const capabilityKey = ({ capability, target }: BotCapability) => capability + '/' + target

export function pairedRead({ capability, target }: BotCapability): BotCapability | undefined {
  if (capability === 'web.interact') return { capability: 'web.read', target }
  if (capability === 'desktop.interact') return { capability: 'desktop.observe', target }
}

function paired(list: (BotCapability & {required?: boolean})[]) {
  return list.every(item => {
    const read = pairedRead(item)
    return !read || list.some(r => capabilityKey(r) === capabilityKey(read) && (!item.required || r.required))
  })
}

function isDeclaration(item: unknown, node: boolean): item is BotCapability {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false
  const entry = item as Partial<NodeCapability>
  return Object.keys(item).length === (node ? 3 : 2)
    && Object.hasOwn(item, 'capability') && Object.hasOwn(item, 'target')
    && !!entry.capability && capabilityIds.includes(entry.capability)
    && typeof entry.target === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(entry.target)
    && (!node || (Object.hasOwn(item, 'required') && typeof entry.required === 'boolean'))
}

function validList(data: unknown, node: boolean) {
  return Array.isArray(data) && data.length <= maxCapabilities && data.every(item => isDeclaration(item, node))
    && new Set(data.map(capabilityKey)).size === data.length && paired(data)
}

export function botCapabilities(data: unknown): BotCapability[] {
  if (!validList(data, false)) return []
  return (data as BotCapability[]).map(({ capability, target }) => ({ capability, target }))
}

export function nodeCapabilities(policy: NodePolicy) {
  if (policy.capabilities === undefined && policy.capabilityActorId === undefined) return []
  if (!Number.isSafeInteger(policy.capabilityActorId) || policy.capabilityActorId! <= 0 ||
      !policy.capabilities?.length || !validList(policy.capabilities, true))
    throw Error(t('节点能力配置无效，请重新选择目标。'))
  return policy.capabilities
}

// A replacement Bot must never inherit the previous actor's selections.
export function resolveCapabilities(policy: NodePolicy, actor: TeamActor) {
  const node = nodeCapabilities(policy)
  if (!node.length) return []
  const ceiling = new Set(botCapabilities(actor.botConfig?.capabilities).map(capabilityKey))
  if (actor.id !== policy.capabilityActorId || !actor.enabled || actor.kind !== 'bot' ||
      node.some(item => !ceiling.has(capabilityKey(item))))
    throw Error(t('Bot 或能力范围已变化，请重新配置节点权限。'))
  return node
}

export function capabilitySummary(policy?: NodePolicy) {
  return policy?.capabilities?.map(item => [
    capabilityLabel(item.capability), item.target, item.required ? t('必需') : t('可选'),
  ].join(' · ')).join('、')
}

export function selectCapability<T extends BotCapability & { required?: boolean }>(list: T[], item: T, enabled: boolean) {
  const key = capabilityKey(item)
  const next = list.filter(row => capabilityKey(row) !== key)
  if (!enabled) return next.filter(row => {
    const read = pairedRead(row)
    return !read || capabilityKey(read) !== key
  })
  const read = pairedRead(item)
  if (read) {
    const i = next.findIndex(row => capabilityKey(row) === capabilityKey(read))
    if (i < 0) next.push({ ...item, ...read })
    else if (item.required) next[i] = { ...next[i], required: true }
  }
  if (item.required === false) next.forEach((row, i) => {
    const pair = pairedRead(row)
    if (pair && capabilityKey(pair) === key) next[i] = { ...row, required: false }
  })
  return [...next, item]
}
