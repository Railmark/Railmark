import type { TeamActor } from '../cloud/types'
import type { AgentRequest } from '../mygo-automation'
import type { Delivery } from '../mygo'
import { deliveryId } from '../orchestration/delivery'
import { canEditWorkflow } from '../orchestration/providers'
import type { CollabSession } from './types'

type Request = Omit<AgentRequest, 'prompt'>

export function deliveryActors(session: CollabSession, projects: Delivery[], request: Request, actors: TeamActor[]) {
  const stage = session.stages[session.stageIndex]
  const cloud = request.mode === 'cloud'
  const keys = projects.map(target => deliveryId(target, cloud))
  if (session.workflowSnapshot && (new Set(keys).size !== projects.length ||
    projects.some(p => !p.directoryId || !p.group || !p.branch || (cloud && !p.projectId))))
    throw Error('交付目标缺失或重复，请重新核对仓库绑定')
  if (stage.slot !== 'coder' || !stage.targetActors) return projects.map(() => request)
  if (Object.keys(stage.targetActors).some(key => !keys.includes(key))) throw Error('研发分工引用了其他交付目标')
  return keys.map(key => {
    const id = stage.targetActors?.[key]
    if (!id || id === stage.actorId) return request
    const actor = actors.find(a => a.id === id && a.enabled && a.kind === 'bot' &&
      (!cloud || a.teamId === request.cloudTeamId))
    if (!actor) throw Error('指定仓库研发成员不可用')
    const engine = actor.botEngine ?? 'codex'
    const provider = engine === 'custom' || engine === 'grok' ? 'api:' + engine : engine
    if (!canEditWorkflow(provider)) throw Error('指定仓库研发成员的执行引擎不支持代码变更')
    return { ...request, actorId: String(actor.id), engine: provider, model: actor.botConfig?.modelOverride ?? '',
      thinking: actor.botConfig?.reasoningEffort ?? '' }
  })
}
