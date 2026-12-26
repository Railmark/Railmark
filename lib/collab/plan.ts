import { linkedAssets } from './assets'
import type { Requirement } from '../mygo'
import type { TeamActor, TeamWorkflow } from '../cloud/types'
import { resolvePlan } from '../orchestration/plan'
import { useTeamStore } from '../cloud/team-store'
import { detectBotRunnersClient } from '../bot-assist-client'
import { BOT_ENGINE_LABELS } from '../cloud/workflow-templates'
import { t } from '../i18n'
import type { CollabSession, CollabStage } from './types'

export function currentMember(state = useTeamStore.getState()) {
  const team = state.teams.find(item => item.id === state.activeTeamId)
  const cloud = team?.source === 'cloud'
  const humans = state.actors.filter(a => a.teamId === team?.id && a.kind === 'human' && a.enabled)
  const member = humans.find(a => a.userId === (cloud ? state.user?.id : 'local-owner'))
    ?? (cloud ? undefined : humans[0])
  return { team, cloud, member }
}

export function stagesFor(requirement: Requirement, flow: TeamWorkflow): CollabStage[] {
  const state = useTeamStore.getState()
  const { team, cloud, member } = currentMember(state)
  if (!team || !member) throw Error(t('当前账号尚未绑定团队成员席位'))
  const plan = resolvePlan({ ...state, teamId: team.id, requirement, cloud }, {}, { workflow: flow.id })
  const stages = plan.steps.map(step => ({
    slot: step.slot, title: step.label,
    actorId: step.slot === 'freeze' ? requirement.productActorId || member.id : step.actorId || 0,
  }))
  // Older three-stage templates have a single planner with no explicit clarification slot.
  if (stages[0]?.slot === 'freeze' && stages[1]?.slot === 'architect') {
    stages.splice(0, 0, { ...stages[1], title: t('需求分析'), slot: 'clarifier' })
  }
  for (const stage of stages) {
    if (!state.actors.some(a => a.id === stage.actorId && a.enabled && a.teamId === team.id))
      throw Error('请为「' + stage.title + '」指定可用成员')
  }
  return stages
}

export function runnerId(actor: TeamActor) {
  const engine = actor.botEngine ?? 'codex'
  if (engine === 'grok') return 'api:grok'
  if (engine === 'custom') return 'api:custom'
  return engine
}

export async function checkRunners(stages: CollabStage[], actors: TeamActor[]) {
  const snapshot = await detectBotRunnersClient()
  if (snapshot.runtime !== 'desktop') throw Error(t('请在桌面端启动协作'))
  for (const { actorId } of stages) {
    const actor = actors.find(a => a.id === actorId)
    if (!actor?.enabled) throw Error('当前节点成员已停用')
    if (actor.kind === 'human') continue
    const id = runnerId(actor)
    const available = id.startsWith('api:')
      ? snapshot.directProviders?.some(d => d.id === id.slice(4) && d.configured)
      : snapshot.runners.some(r => r.id === id && r.available)
    if (!available) throw Error(t('未检测到 {0}', BOT_ENGINE_LABELS[actor.botEngine ?? 'codex']))
  }
}

export function newSession(req: Requirement, flow: TeamWorkflow, name: string, stages: CollabStage[]): CollabSession {
  return {
    id: crypto.randomUUID(), requirementId: req.id, requirementKey: req.key, workflowId: flow.id,
    name: name.trim() || req.title, status: 'running', stageIndex: 0, stages,
    messages: [], docs: [], comments: [], assets: linkedAssets(req.sourceUrl || ''), revision: 0, updatedAt: new Date().toISOString(),
  }
}
