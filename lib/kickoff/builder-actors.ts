import { scopeKey } from '../cloud/scope'
import type { BotEngine, TeamActor } from '../cloud/types'
import { detectMachineLeakReason } from '../cloud/workflow-record-sanitize'
import { allowsHumanExecution, assignmentKey, readAssignment } from '../collab/node-assignments'
import { isolatedEngine } from '../consult/labels'
import { catalog, isSlot, type Slot } from '../orchestration/catalog'
import { slotForBot } from '../orchestration/graph'
import type { Policy, Step } from '../orchestration/plan'
import { label as l, type Arrangement, type Draft } from './draft'
import { roster, stale } from './requirement'

export type TaskRole = Slot | 'custom'
export type BotIdea = { name: string; engine: BotEngine; instructions: string }
export const privateId = () => Number.parseInt(crypto.randomUUID().replaceAll('-', '').slice(0, 13), 16)

export function privateBot(teamId: number, role: TaskRole, { name, engine, instructions }: BotIdea): TeamActor {
  if (role !== 'custom' && !isSlot(role)) throw stale()
  const preset = role === 'custom' ? undefined : catalog[role]
  if (!name.trim() || name.trim().length > 64 || /[\r\n]/.test(name) || !instructions.trim() || instructions.length > 1800)
    throw Error(l('请填写 Bot 名称和任务说明', 'Enter a bot name and instructions.'))
  if ([name, instructions].some(detectMachineLeakReason))
    throw Error(l('请移除源码、凭据或本机路径', 'Remove source, credentials and local paths.'))
  if (!isolatedEngine(engine)) throw Error(l('请选择支持的执行引擎', 'Choose a supported engine.'))
  return {
    id: privateId(),
    teamId,
    kind: 'bot',
    enabled: true,
    triggerMode: 'manual',
    botEngine: engine,
    displayName: name.trim(),
    botRole: preset?.botRole ?? 'custom',
    botPrompt: instructions.trim(),
    botConfig: { slotKey: role === 'custom' ? undefined : role, builtinSkillIds: [...(preset?.builtinSkillIds ?? [])] },
  }
}

export function roleFor(d: Draft, a: Arrangement, nodeId: string): Step['slot'] | undefined {
  const data = a.flow.nodes.find(n => n.id === nodeId)?.data
  if (data?.kind === 'review') return 'review'
  if (data?.kind !== 'bot') return
  const bot = [...roster(d).actors, ...a.bots].find(b => b.kind === 'bot' && b.id === data.botActorId)
  if (bot) return slotForBot(bot)
}

export function actorChoices(d: Draft, a: Arrangement, nodeId: string): TeamActor[] {
  const { actors, humans, squad, team } = roster(d)
  const slot = roleFor(d, a, nodeId)
  if (!slot || slot === 'freeze' || a.flow.teamId !== team.id) return []
  const { approverId } = readAssignment(assignmentKey(scopeKey(), a.base?.id ?? a.flow.id, nodeId))
  const available = actors.filter(actor => !squad || squad.actorIds.includes(actor.id))
  return available.concat(a.bots).filter(actor =>
    actor.enabled && actor.teamId === team.id && actor.id !== approverId &&
    (actor.kind === 'human'
      ? allowsHumanExecution(slot) && humans.some(h => h.id === actor.id)
      : slotForBot(actor) === slot))
}

// Keep the original graph and team settings available for fresh validation.
// Edited graphs run under a new local ID and never count as a team workflow.
export function privateCopy(a: Arrangement): Arrangement {
  const next = structuredClone(a)
  if (a.source) {
    next.base = structuredClone(a.flow)
    next.flow.id = privateId()
    next.flow.isDefault = false
    delete next.source
  }
  return next
}

export function pruneBots(a: Arrangement) {
  const used = new Set(a.flow.nodes.flatMap(n => [n.data.botActorId, a.assignments?.[n.id]]))
  a.bots = a.bots.filter(b => used.has(b.id))
  return a
}

function canEdit(d: Draft) {
  if (!d.confirmed || !['flows', 'preview'].includes(d.phase) || d.request || d.intent || d.result) throw stale()
}

export function assignActor(d: Draft, a: Arrangement, nodeId: string, actorId: number): Arrangement {
  canEdit(d)
  const actor = actorChoices(d, a, nodeId).find(b => b.id === actorId)
  if (!actor) throw Error(l('该成员或 Bot 无法执行这项任务', 'This participant cannot perform the task.'))
  const next = structuredClone(a)
  next.assignments = { ...next.assignments, [nodeId]: actor.id }
  if (actor.kind === 'bot' && !next.source) {
    const data = next.flow.nodes.find(n => n.id === nodeId)!.data
    Object.assign(data, { botActorId: actor.id, botRole: actor.botRole, botEngine: actor.botEngine })
  }
  return pruneBots(next)
}

export function assignBot(d: Draft, a: Arrangement, nodeId: string, idea: BotIdea) {
  const slot = roleFor(d, a, nodeId)
  if (!slot || slot === 'freeze' || slot === 'review') throw stale()
  const next = privateCopy(a)
  const bot = privateBot(next.flow.teamId, slot, idea)
  next.bots.push(bot)
  return assignActor(d, next, nodeId, bot.id)
}

// The selector is advisory. Re-resolve every saved override against the live
// roster and the requirement's policy at preview and again at confirmation.
export function executionBindings(d: Draft, a: Arrangement, defaults: Policy, policy: Policy) {
  const bindings = { ...policy.bindings }
  for (const [id, actorId] of Object.entries(a.assignments ?? {})) {
    const locked = policy.bindings?.[id] ?? defaults.bindings?.[id]
    if (locked != null && locked !== actorId)
      throw Error(l('该任务已指定执行人，请核对分工', 'The task has a required executor. Review assignments.'))
    if (!actorChoices(d, a, id).some(actor => actor.id === actorId)) throw stale()
    bindings[id] = actorId
  }
  return bindings
}
