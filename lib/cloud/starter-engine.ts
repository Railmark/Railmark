import { commitLocal, desktopProfile } from './desktop-profile'
import { loadLocalTeamSnapshot, sliceLocalSnapshot, writeLocal } from './local-team-store'
import { useTeamStore } from './team-store'
import type { BotEngine, BotRole, TeamActor, TeamWorkflow } from './types'
import { BOT_ROLE_PRESETS } from './workflow-templates'

export const STARTER_ENGINE_PRIORITY: readonly BotEngine[] = [
  'claude', 'codex', 'gemini', 'opencode', 'antigravity', 'pi', 'grok', 'custom',
]

const STARTER_ROLES: ReadonlySet<BotRole> = new Set(['planner', 'coder', 'verifier'])

let syncChain: Promise<void> = Promise.resolve()

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = syncChain.then(task, task)
  syncChain = result.then(() => undefined, () => undefined)
  return result
}

export function pickPreferredStarterEngine(
  runners: Array<{ id: string; available: boolean }>,
  directProviders?: Array<{ id: string; configured: boolean }>,
): BotEngine {
  for (const engine of STARTER_ENGINE_PRIORITY) {
    const ready = engine === 'grok' || engine === 'custom'
      ? directProviders?.some(provider => provider.id === engine && provider.configured)
      : runners.some(runner => runner.id === engine && runner.available)
    if (ready) return engine
  }
  return 'claude'
}

export function pickReadyEngineFromTools(tools: Record<string, { status: string }>): BotEngine | undefined {
  return STARTER_ENGINE_PRIORITY.find(engine => tools[engine]?.status === 'ready')
}

function isUnmodifiedStarterBot(actor: TeamActor): actor is TeamActor & { botRole: BotRole } {
  if (actor.kind !== 'bot' || !actor.botRole || !STARTER_ROLES.has(actor.botRole)) return false
  const preset = BOT_ROLE_PRESETS[actor.botRole]
  if (actor.displayName !== preset.defaultName) return false
  const prompt = actor.botPrompt?.trim() ?? ''
  return prompt === '' || prompt === preset.defaultPrompt.trim()
}

function shouldSyncBotEngine(
  actor: TeamActor & { botRole: BotRole },
  preferred: BotEngine,
  tools?: Record<string, { status: string }>,
): boolean {
  if (actor.botEngine === preferred) return false
  if (!tools) return true
  const current = actor.botEngine
  if (!current) return true
  if (actor.botRole === 'planner' && current === 'grok') return true
  return tools[current]?.status !== 'ready'
}

function patchStarterWorkflows(
  workflows: TeamWorkflow[],
  teamId: number,
  updatedEngines: Map<number, BotEngine>,
  preferred: BotEngine,
  tools?: Record<string, { status: string }>,
): { workflows: TeamWorkflow[]; changed: boolean } {
  let changed = false
  const next = workflows.map(workflow => {
    if (workflow.teamId !== teamId) return workflow
    let workflowChanged = false
    const nodes = workflow.nodes.map(node => {
      if (node.data.kind !== 'bot') return node
      const botId = node.data.botActorId
      const targetFromBot = botId !== undefined ? updatedEngines.get(botId) : undefined
      let nextEngine = targetFromBot
      if (!nextEngine && botId === undefined && node.data.botRole && STARTER_ROLES.has(node.data.botRole)) {
        const cur = node.data.botEngine
        const needsUpdate = !tools || !cur || (node.data.botRole === 'planner' && cur === 'grok') || tools[cur]?.status !== 'ready'
        if (needsUpdate && cur !== preferred) nextEngine = preferred
      }
      if (!nextEngine || nextEngine === node.data.botEngine) return node
      workflowChanged = true
      return { ...node, data: { ...node.data, botEngine: nextEngine } }
    })
    if (!workflowChanged) return workflow
    changed = true
    return { ...workflow, nodes }
  })
  return { workflows: changed ? next : workflows, changed }
}

async function applyStarterEngine(preferred: BotEngine, tools?: Record<string, { status: string }>): Promise<boolean> {
  return enqueue(async () => {
    const store = useTeamStore.getState()
    const activeTeam = store.teams.find(team => team.id === store.activeTeamId)
    if (activeTeam && activeTeam.source !== 'local') return false
    const snap = loadLocalTeamSnapshot()
    const teamId = activeTeam?.id ?? snap.activeTeamId
    const targetTeam = snap.teams.find(team => team.id === teamId)
    if (!targetTeam || targetTeam.source !== 'local') return false

    const updatedEngines = new Map<number, BotEngine>()
    const actors = snap.actors.map(actor => {
      if (actor.teamId !== teamId || !isUnmodifiedStarterBot(actor)) return actor
      if (!shouldSyncBotEngine(actor, preferred, tools)) return actor
      updatedEngines.set(actor.id, preferred)
      return { ...actor, botEngine: preferred }
    })
    const wfResult = patchStarterWorkflows(snap.workflows, teamId, updatedEngines, preferred, tools)
    if (updatedEngines.size === 0 && !wfResult.changed) return false

    const nextSnap = {
      ...snap,
      actors: updatedEngines.size > 0 ? actors : snap.actors,
      workflows: wfResult.workflows,
    }
    const saved = desktopProfile() ? await commitLocal(nextSnap) : writeLocal(nextSnap)
    const latest = useTeamStore.getState()
    if (latest.initialized && latest.activeTeamId === teamId) {
      useTeamStore.setState(sliceLocalSnapshot(saved, teamId))
    }
    return true
  })
}

export async function syncLocalStarterEnginesFromTools(
  tools: Record<string, { status: string }>,
): Promise<BotEngine | undefined> {
  const preferred = pickReadyEngineFromTools(tools)
  if (!preferred) return undefined
  await applyStarterEngine(preferred, tools)
  return preferred
}

export async function applyEngineToStarterBots(engine: BotEngine): Promise<boolean> {
  return applyStarterEngine(engine)
}
