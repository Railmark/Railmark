import { detectBotRunnersClient } from '../bot-assist-client'
import type { BotEngine } from '../cloud/types'
import type { Workspace } from '../mygo'
import { readableError } from '../utils'
import { bindingFor } from './agent'
import { createFlow, recommendFlow, recommendOwner } from './controller'
import { label as l, type Draft } from './draft'
import { clearProposal } from './editor'
import { roster, stale } from './requirement'

function isEngineReady(
  engine: BotEngine | undefined,
  runners: Array<{ id: string; available: boolean }>,
  directProviders?: Array<{ id: string; configured: boolean }>,
): boolean {
  if (!engine) return false
  return engine === 'grok' || engine === 'custom'
    ? !!directProviders?.some((p) => p.id === engine && p.configured)
    : runners.some((r) => r.id === engine && r.available)
}

function pickAvailableEngine(
  scope: string,
  runners: Array<{ id: string; available: boolean }>,
  directProviders?: Array<{ id: string; configured: boolean }>,
): BotEngine | undefined {
  const preferred = bindingFor(scope)?.provider.replace(/^api:/, '')
  const engines: BotEngine[] = ['claude', 'codex', 'gemini', 'opencode', 'antigravity', 'pi', 'custom', 'grok']
  const usable = engines.filter((e) => isEngineReady(e, runners, directProviders))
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
    if (cloud) return { ...stage, manual: true }
    const detected = await detectBotRunnersClient()
    check()
    const scopedBots = actors.filter((a) => a.kind === 'bot' && (!squad || squad.actorIds.includes(a.id)))
    const hasReadyBot = scopedBots.some((a) => isEngineReady(a.botEngine, detected.runners, detected.directProviders))
    if (hasReadyBot) return { ...stage, manual: true }
    const engine = pickAvailableEngine(scope, detected.runners, detected.directProviders)
    if (!engine)
      return {
        ...stage,
        manual: true,
        reason: scopedBots.length > 0
          ? l(
              '当前 Bot 绑定引擎均不可用，请先安装或配置可用引擎，或由负责人人工接手。',
              'No starter bot engine is available. Install or configure an engine, or let the owner handle this manually.',
            )
          : l('没有可用执行环境，可由负责人接手。', 'No available runner. The owner can take over.'),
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
