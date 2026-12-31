import { detectBotRunnersClient } from '../bot-assist-client'
import type { BotEngine } from '../cloud/types'
import type { Workspace } from '../mygo'
import { readableError } from '../utils'
import { bindingFor } from './agent'
import { createFlow, recommendFlow, recommendOwner } from './controller'
import { label as l, type Draft } from './draft'
import { clearProposal } from './editor'
import { roster, stale } from './requirement'

async function availableEngine(scope: string): Promise<BotEngine | undefined> {
  const preferred = bindingFor(scope)?.provider.replace(/^api:/, '')
  const { runners, directProviders } = await detectBotRunnersClient()
  const engines: BotEngine[] = ['codex', 'claude', 'pi', 'custom', 'grok']
  const usable = engines.filter((e) =>
    e === 'grok' || e === 'custom'
      ? directProviders?.some((p) => p.id === e && p.configured)
      : runners.some((r) => r.id === e && r.available),
  )
  return usable.find((e) => e === preferred) ?? usable[0]
}

// One UI transition, two dependent decisions. Never mutate team assets or dispatch here.
export async function prepareDelivery(
  scope: string,
  draft: Draft,
  workspace: Workspace,
  check: () => void,
  progress: (draft: Draft) => void,
) {
  if (!draft.confirmed || draft.request || draft.result) throw stale()
  const fresh = clearProposal(draft)
  const { member, squad, actors, cloud, humans } = roster(fresh)
  let stage: Draft = { ...fresh, phase: 'people' }
  try {
    stage = await recommendOwner(scope, fresh)
    check()
    stage = { ...stage, ownerReason: stage.reason }
    if (!stage.owner && !fresh.previousOwner && humans.length === 1 && (!squad || squad.actorIds.includes(member.id)))
      stage.owner = member.id
    progress(stage)
    if (!stage.owner) return stage
    stage = await recommendFlow(scope, stage, workspace)
    check()
    if (stage.arrangement) return stage
    const anyBot = actors.some((a) => a.kind === 'bot' && (!squad || squad.actorIds.includes(a.id)))
    if (cloud || anyBot) return { ...stage, manual: true }
    const engine = await availableEngine(scope)
    check()
    if (!engine)
      return {
        ...stage,
        manual: true,
        reason: l('没有可用执行环境，可由负责人接手。', 'No available runner. The owner can take over.'),
      }
    stage = { ...stage, botEngine: engine }
    progress(stage)
    const arrangement = await createFlow(scope, stage, engine)
    check()
    return {
      ...stage,
      arrangement,
      manual: false,
      reason: l('已按需求起草专用流程与所需 Bot。', 'Drafted the workflow and missing bots for this issue.'),
    }
  } catch (error) {
    check()
    return {
      ...stage,
      phase: 'flows' as const,
      manual: false,
      rejected: true,
      reason: l('未能完成推荐，可重试或手动安排。', 'Could not finish recommendations. Retry or plan manually.'),
      unavailable: [...(stage.unavailable || []), readableError(error)],
    }
  }
}
