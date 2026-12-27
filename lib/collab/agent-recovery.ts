import { Automation, type AgentRequest } from '../mygo-automation'
import type { TeamActor } from '../cloud/types'
import type { Requirement } from '../mygo'
import { sha256Hex } from '../orchestration/hash'
import type { CollabSession } from './types'
import type { DeliveryRecord } from './delivery-records'

type Replay = { evidence: string[], reports: string[], record: DeliveryRecord }

// The lock token and local repository paths are excluded. The exact plan,
// actor, acceptance revision and upstream messages still have to match.
export function recoveryKey(s: CollabSession, req: Requirement, actor: TeamActor, codeMode: boolean) {
  return sha256Hex(JSON.stringify([s.id, s.runId, s.stageIndex, s.workflowSnapshot?.version, s.stages,
    s.messages, s.docs, s.comments, req.id, req.revision, req.acceptance, req.projects,
    actor.id, actor.botConfig, actor.botPrompt, codeMode]))
}

export class MissingReply extends Error {}
export class UncertainReply extends Error {}

export function interrupted(error: unknown) {
  return error instanceof Error && /network|connection|disconnected|failed to fetch|网络中断|连接中断|连接已关闭/i.test(error.message)
}

export async function retryLookup(request: Omit<AgentRequest, 'prompt'>, key: string, retries: number, signal: AbortSignal) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 400 * attempt))
    signal.throwIfAborted()
    try { return await recover(request, key) }
    catch (error) {
      if (!interrupted(error) && !(error instanceof MissingReply) && !String(error).includes('执行中的轮次')) throw error
    }
  }
  throw new UncertainReply('连接中断，已保留本轮执行计划，请恢复连接后核对原结果')
}

export async function recover(request: Omit<AgentRequest, 'prompt'>, replayKey: string) {
  const result = await Automation.recoverAgent({ ...request, replayKey, prompt: '' })
  if (!result?.reply || result.key !== replayKey) throw new MissingReply('上轮结果不可用')
  const data: Replay = JSON.parse(result.data)
  if (!Array.isArray(data.evidence) || !Array.isArray(data.reports) || !Array.isArray(data.record?.checks))
    throw Error('上轮回执不完整，请核对执行记录')
  return { ...data, reply: result.reply }
}
